import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import turnTimer from "../turn-timer.ts";
import { createLivenessHost } from "../lib/subagent-liveness.ts";
import { terminalActivity } from "../lib/terminal-progress.ts";

const registry = Symbol.for("@agegr/pi-web/session-liveness/v1");
const globals = globalThis as Record<symbol, unknown>;

function harness(hasUI = true) {
	const handlers = new Map<string, (event: unknown, ctx: ExtensionContext) => void>();
	const statuses: (string | undefined)[] = [];
	let idle = true;
	const ctx = {
		hasUI,
		mode: hasUI ? "tui" : "print",
		isIdle: () => idle,
		sessionManager: { getSessionId: () => "timer-parent" },
		ui: {
			setStatus: (_key: string, value: string | undefined) => statuses.push(value?.split(" ").at(-1)),
			theme: { fg: (_color: string, value: string) => value },
		},
	} as unknown as ExtensionContext;
	turnTimer({ on: (name: string, handler: (event: unknown, ctx: ExtensionContext) => void) => handlers.set(name, handler) } as unknown as ExtensionAPI);
	return {
		fire(name: string) {
			if (name === "agent_start") idle = false;
			if (name === "agent_settled") idle = true;
			handlers.get(name)?.({}, ctx);
		},
		statuses,
		last: () => statuses.at(-1),
	};
}

test("counts overlapping foreground, child and Bash work once, then pauses and resumes", (t) => {
	t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 0 });
	t.mock.method(performance, "now", () => Date.now());
	const clock = t.mock.timers;
	const host = createLivenessHost();
	globals[registry] = host;
	let childActive = false;
	const release = host.register({ name: "pi-subagents", sessionId: "timer-parent", isActive: () => childActive });
	let bashActive = false;
	t.mock.method(terminalActivity, "isActive", () => bashActive);
	const ui = harness();
	t.after(() => { ui.fire("session_shutdown"); release(); delete globals[registry]; });

	ui.fire("session_start");
	ui.fire("agent_start");
	clock.tick(1000);
	assert.equal(ui.last(), "1s");
	childActive = true;
	ui.fire("agent_end");
	ui.fire("agent_settled");
	clock.tick(1000);
	assert.equal(ui.last(), "2s", "child work continues timing after the parent settles");

	bashActive = true;
	clock.tick(250);
	childActive = false;
	clock.tick(750);
	assert.equal(ui.last(), "3s", "Bash keeps the timer running after the child exits");
	bashActive = false;
	clock.tick(250); // Next spinner/timer sample sees Bash stop.
	clock.tick(1750);
	assert.equal(ui.last(), "3s", "idle time does not accumulate");

	ui.fire("agent_start");
	clock.tick(1000);
	ui.fire("agent_end");
	clock.tick(1000);
	assert.equal(ui.last(), "5s", "time between low-level end and final settlement still counts");
	ui.fire("agent_settled");
	clock.tick(5000);
	assert.equal(ui.last(), "5s");
});

test("detects background-only work after startup and clears the status at shutdown", (t) => {
	t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 0 });
	t.mock.method(performance, "now", () => Date.now());
	const clock = t.mock.timers;
	let bashActive = false;
	const check = t.mock.method(terminalActivity, "isActive", () => bashActive);
	const ui = harness();
	ui.fire("session_start");
	ui.fire("session_start");
	check.mock.resetCalls();
	clock.tick(250);
	assert.equal(check.mock.callCount(), 1, "only one poll survives repeated session starts");
	bashActive = true;
	clock.tick(250);
	clock.tick(1000);
	assert.equal(ui.last(), "1s");
	ui.fire("session_shutdown");
	assert.equal(ui.last(), undefined);
	const calls = check.mock.callCount();
	clock.tick(5000);
	assert.equal(check.mock.callCount(), calls);
});

test("headless sessions do not render or poll", (t) => {
	t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 0 });
	const check = t.mock.method(terminalActivity, "isActive", () => true);
	const ui = harness(false);
	ui.fire("session_start");
	ui.fire("agent_start");
	t.mock.timers.tick(1000);
	ui.fire("agent_end");
	ui.fire("agent_settled");
	ui.fire("session_shutdown");
	assert.equal(check.mock.callCount(), 0);
	assert.deepEqual(ui.statuses, []);
});
