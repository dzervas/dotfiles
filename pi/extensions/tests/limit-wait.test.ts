import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

const piTuiStub = `
export const Key = { escape: "escape", return: "return", ctrl: (k) => k };
export function matchesKey(data, key) {
  return String(data) === String(key);
}
export function wrapTextWithAnsi(text) {
  return [String(text)];
}
`;
const piTuiStubUrl = `data:text/javascript,${encodeURIComponent(piTuiStub)}`;
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === "@earendil-works/pi-tui") {
    return { url: ${JSON.stringify(piTuiStubUrl)}, shortCircuit: true };
  }
  if (specifier.startsWith("./") && !specifier.endsWith(".ts")) {
    return next(specifier + ".ts", context);
  }
  return next(specifier, context);
}
`)}`, import.meta.url);

const limitWait = (await import("../limit-wait.ts")).default;

const CPA_ERROR =
	'cpa API error (429): {"code":"model_cooldown","last_upstream_error":"usage_limit_reached: The usage limit has been reached","message":"All credentials for model gpt-6.3-astra are cooling down (last error: usage_limit_reached: The usage limit has been reached)","model":"gpt-6.3-astra","reset_seconds":5239,"reset_time":"1h27m18s"}';

function harness() {
	const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
	const widgets: string[][] = [];
	const sent: unknown[] = [];
	const aborts: number[] = [];
	const ctx = {
		mode: "tui",
		hasUI: true,
		isIdle: true,
		hasPendingMessages: false,
		abort: async () => { aborts.push(Date.now()); },
		ui: {
			theme: { fg: (_color: string, text: string) => text },
			setWidget: (_key: string, lines: string[] | undefined) => { if (lines) widgets.push(lines); },
			notify: () => {},
			async custom() { return "wait"; },
			onTerminalInput: () => () => {},
		},
	};
	const pi = {
		on: (name: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(name, handler),
		registerCommand: () => {},
		sendMessage: (message: unknown) => sent.push(message),
	};
	limitWait(pi as never);
	return {
		ctx,
		aborts,
		sent,
		widgets,
		emitAgentEnd: async (errorMessage: string) => {
			await handlers.get("agent_end")!(
				{ messages: [{ role: "assistant", stopReason: "error", errorMessage }] },
				ctx,
			);
		},
	};
}

test("accepting the retry waits until the cpa reset, not immediately", async () => {
	const h = harness();
	await h.emitAgentEnd(CPA_ERROR);
	assert.equal(h.sent.length, 0, "no resume should be triggered immediately");
	assert.equal(h.aborts.length, 1, "Pi's auto-retry must be cancelled");
	const widget = h.widgets.at(-1)!;
	assert.ok(widget.some((line) => /retrying in 1:2[0-9]/.test(line)), widget.join("\n"));
	assert.ok(widget.some((line) => /Reset in 1:2[0-9]/.test(line)), widget.join("\n"));
});

test("a 429 without reset info falls back to a scaled wait", async () => {
	const h = harness();
	await h.emitAgentEnd('cpa API error (429): {"message":"Usage limit reached."}');
	assert.equal(h.sent.length, 0);
	assert.equal(h.aborts.length, 1);
	const first = h.widgets.at(-1)!;
	assert.ok(first.some((line) => /retrying in 10:0[0-9]/.test(line)), first.join("\n"));
	assert.ok(!first.some((line) => /Reset in/.test(line)), first.join("\n"));

	await h.emitAgentEnd('cpa API error (429): {"message":"Usage limit reached."}');
	const second = h.widgets.at(-1)!;
	assert.ok(second.some((line) => /retrying in 20:0[0-9]/.test(line)), second.join("\n"));
	assert.ok(!second.some((line) => /Reset in/.test(line)), second.join("\n"));
});
