import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import liveTps from "../live-tps.ts";
import { estimateTokens, formatTps } from "../lib/live-tps.ts";

function harness(hasUI = true) {
	const handlers = new Map<
		string,
		(event: Record<string, unknown>, ctx: ExtensionContext) => void
	>();
	const statuses: (string | undefined)[] = [];
	const ctx = {
		hasUI,
		mode: hasUI ? "tui" : "print",
		sessionManager: { getSessionId: () => "tps-session" },
		ui: {
			setStatus: (_key: string, value: string | undefined) =>
				statuses.push(value === undefined ? undefined : `dim(${value})`),
			theme: {
				fg: (_color: string, value: string) => value,
			},
		},
	} as unknown as ExtensionContext;
	liveTps({
		on: (
			name: string,
			handler: (event: Record<string, unknown>, ctx: ExtensionContext) => void,
		) => handlers.set(name, handler),
	} as unknown as ExtensionAPI);
	return {
		fire(name: string, event: Record<string, unknown> = {}) {
			handlers.get(name)?.(event, ctx);
		},
		statuses,
		last: () => statuses.at(-1),
	};
}

function startStreaming(ui: ReturnType<typeof harness>, output = 0) {
	ui.fire("message_start", {
		message: { role: "assistant", usage: { output } },
	});
}

test("formats tps and estimates tokens from stream deltas", () => {
	assert.equal(formatTps(12.34), "12.3");
	assert.equal(formatTps(120.4), "120");
	assert.equal(formatTps(Number.NaN), "0.0");
	assert.equal(estimateTokens(40, 1), 10);
	assert.equal(estimateTokens(4, 1), 1);
	assert.equal(estimateTokens(0, 0), 0);
});

test("shows live estimated tps, then final provider tps, and stops updating", (t) => {
	t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 0 });
	t.mock.method(performance, "now", () => Date.now());
	const ui = harness();
	t.after(() => ui.fire("session_shutdown"));

	ui.fire("session_start");
	startStreaming(ui);
	ui.fire("message_update", {
		message: { role: "assistant", usage: { output: 0 } },
		assistantMessageEvent: { type: "text_delta", delta: "x".repeat(40) },
	});
	t.mock.timers.tick(1000);
	assert.equal(ui.last(), "dim(󰓅 10.0 tps)");

	ui.fire("message_end", {
		message: { role: "assistant", usage: { output: 50 } },
	});
	assert.equal(ui.last(), "dim(󰓅 50.0 tps)");

	const count = ui.statuses.length;
	t.mock.timers.tick(5000);
	assert.equal(ui.statuses.length, count, "timer stops after the message ends");
});

test("prefers provider-reported output tokens while streaming and clears on shutdown", (t) => {
	t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 0 });
	t.mock.method(performance, "now", () => Date.now());
	const ui = harness();

	ui.fire("session_start");
	startStreaming(ui);
	ui.fire("message_update", {
		message: { role: "assistant", usage: { output: 20 } },
		assistantMessageEvent: { type: "text_delta", delta: "hello" },
	});
	t.mock.timers.tick(500);
	assert.equal(ui.last(), "dim(󰓅 40.0 tps)");

	ui.fire("session_shutdown");
	assert.equal(ui.last(), undefined);
	const count = ui.statuses.length;
	t.mock.timers.tick(5000);
	assert.equal(ui.statuses.length, count, "timer stops at shutdown");
});

test("headless sessions render no status and start no timer", (t) => {
	t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 0 });
	t.mock.method(performance, "now", () => Date.now());
	const ui = harness(false);

	ui.fire("session_start");
	startStreaming(ui);
	ui.fire("message_update", {
		message: { role: "assistant", usage: { output: 0 } },
		assistantMessageEvent: { type: "text_delta", delta: "1234" },
	});
	t.mock.timers.tick(1000);
	ui.fire("message_end", {
		message: { role: "assistant", usage: { output: 10 } },
	});
	ui.fire("session_shutdown");
	assert.deepEqual(ui.statuses, []);
});
