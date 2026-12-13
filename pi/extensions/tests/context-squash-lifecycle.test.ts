import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

// Stub Pi's runtime exports and schema construction only. The extension, prompts,
// pressure calculation and squash planner run unchanged.
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, next) {
  const source = specifier === "typebox"
    ? "export const Type = { Object: x => x, Optional: x => x, String: () => ({}) };"
    : specifier === "@earendil-works/pi-coding-agent"
      ? [
          "export const estimateTokens = message => Math.ceil(JSON.stringify(message.content).length / 4);",
          "export const compact = () => { throw Error('unexpected summarization'); };",
          "export const SettingsManager = { inMemory: ({ compaction } = {}) => ({",
          "  getCompactionSettings: model => ({",
          "    enabled: compaction?.enabled ?? true,",
          "    reserveTokens: compaction?.modelOverrides?.[model?.provider + '/' + model?.id]?.reserveTokens ?? compaction?.reserveTokens ?? 16384,",
          "  }),",
          "}) };",
        ].join(' ')
      : undefined;
  if (source) return { url: "data:text/javascript," + encodeURIComponent(source), shortCircuit: true };
  return next(specifier, context);
}
`)}`, import.meta.url);
const { default: contextSquash } = await import("../context-squash.ts");

function harness(contextWindow = 128_000) {
	const handlers = new Map<string, any>();
	const tools = new Map<string, any>();
	const dialogs: string[] = [];
	const messages: any[] = [];
	const compactions: any[] = [];
	const controller = new AbortController();
	const branch: any[] = ["old", "latest"].map((id) => ({
		id,
		parentId: id === "old" ? null : "old",
		type: "message",
		message: {
			role: "toolResult", toolCallId: id, toolName: "read", isError: false,
			content: [{ type: "text", text: "x".repeat(contextWindow * 3) }],
		},
	}));
	let tokens = Math.max(contextWindow * 0.85, contextWindow - 65_000);
	let settings = {};
	let activeTools = ["read", "codemode"];
	const ctx = {
		hasUI: true,
		signal: controller.signal,
		getContextUsage: () => ({ tokens, contextWindow }),
		model: { id: "model", provider: "test" },
		sessionManager: { getBranch: () => branch },
		ui: {
			select: async (title: string) => { dialogs.push(title); return "Yes"; },
			notify: () => {},
		},
		compact: (options: any) => compactions.push(options),
	};
	contextSquash({
		on: (event: string, handler: any) => handlers.set(event, handler),
		getSettings: () => settings,
		registerTool: (tool: any) => tools.set(tool.name, tool),
		getActiveTools: () => [...activeTools],
		setActiveTools: (names: string[]) => { activeTools = [...names]; },
		sendMessage: (...args: any[]) => messages.push(args),
	} as any);
	const emit = async (type: string, overrides: Record<string, unknown> = {}) => {
		assert.ok(handlers.has(type), `missing ${type} handler`);
		return handlers.get(type)({
			type, entries: [], continue: false, outcome: "completed",
			toolResultEntryIds: ["latest"],
			message: { role: "assistant", content: [], stopReason: "stop" },
			...overrides,
		}, ctx);
	};
	const commit = (result: any) => {
		for (const entry of result?.entries ?? []) {
			branch.push({ ...entry, id: `committed-${branch.length}`, parentId: branch.at(-1)?.id });
		}
	};
	return {
		ctx, branch, dialogs, messages, compactions, controller, tools, emit, commit,
		getActiveTools: () => [...activeTools],
		setActiveTools: (names: string[]) => { activeTools = [...names]; },
		setTokens: (value: number) => { tokens = value; },
		setSettings: (value: object) => { settings = value; },
	};
}

const edits = (result: any) => (result?.entries ?? []).filter((entry: any) => entry.type === "context_edit");

test("restored sessions and old tree branches drop only compact's direct declaration", async () => {
	const h = harness();
	for (const event of ["session_start", "session_tree"]) {
		h.setActiveTools(["read", "compact", "codemode"]);
		await h.emit(event);
		assert.deepEqual(h.getActiveTools(), ["read", "codemode"]);
		assert.equal(h.tools.get("compact").exposure, "codemode");
	}
});

test("headless tool turns squash immediately without requesting a provider run", async () => {
	const h = harness();
	h.ctx.hasUI = false;
	const prior = { type: "custom", customType: "another-extension", data: {} };
	const turn = await h.emit("turn_end", { continue: true, entries: [prior] });
	assert.equal(h.dialogs.length, 0);
	assert.deepEqual(edits(turn).map((entry: any) => entry.targetId), ["old"]);
	assert.deepEqual(turn.entries[0], prior);
	assert.equal(turn.continue, undefined);
	h.commit(turn);
	assert.equal(await h.emit("turn_end"), undefined);
	assert.equal(h.branch[0].message.content[0].text.length, 128_000 * 3);
	assert.deepEqual(h.compactions, []);
});

test("starts at the earlier of normal pressure and Pi's model-specific threshold", async () => {
	for (const [window, threshold, settings] of [
		[128_000, 108_800, {}],
		[256_000, 217_600, {}],
		[1_000_000, 935_000, {}],
		[32_000, 15_616, {}],
		[128_000, 88_000, { compaction: { modelOverrides: { "test/model": { reserveTokens: 40_000 } } } }],
	] as const) {
		const h = harness(window);
		h.setSettings(settings);
		h.setTokens(threshold - 1);
		assert.equal(await h.emit("turn_end"), undefined);
		h.setTokens(threshold);
		assert.equal(edits(await h.emit("turn_end")).length, 1);
	}
});

test("skips disabled compaction, failed turns and already-proposed edits", async () => {
	const h = harness();
	h.setSettings({ compaction: { enabled: false } });
	assert.equal(await h.emit("turn_end"), undefined);
	h.setSettings({});
	for (const outcome of ["error", "aborted"]) {
		assert.equal(await h.emit("turn_end", { outcome }), undefined);
	}
	assert.equal(await h.emit("turn_end", {
		entries: [{ type: "context_edit", targetId: "old", replacement: null }],
	}), undefined);
	h.controller.abort();
	assert.equal(await h.emit("turn_end"), undefined);
});

test("still squashes if the estimated savings do not bring context below 50%", async () => {
	const h = harness();
	h.branch[0].message.content = [{ type: "text", text: "x".repeat(16_000) }];
	const turn = await h.emit("turn_end");
	assert.deepEqual(edits(turn).map((entry: any) => entry.targetId), ["old"]);
	assert.equal(turn.continue, undefined);
});

test("session lifecycle resets scheduled compaction", async () => {
	for (const event of ["session_start", "session_shutdown"]) {
		const h = harness();
		await h.emit("turn_end");
		await h.tools.get("compact").execute("call", {}, h.ctx.signal, undefined, h.ctx);
		await h.emit(event);
		await h.emit("agent_settled");
		assert.equal(h.compactions.length, 0);
	}
});

test("explicit codemode compaction skips squashing and resumes on agent_settled", async () => {
	const h = harness();
	const tool = h.tools.get("compact");
	assert.equal(tool.exposure, "codemode");
	const result = await tool.execute("call", { note: "  keep decisions  " }, h.ctx.signal, undefined, h.ctx);
	assert.equal(result.terminate, true);
	assert.equal(await h.emit("turn_end"), undefined);
	assert.equal(h.dialogs.length, 0);
	assert.equal(h.compactions.length, 0);
	await h.emit("agent_settled");
	assert.equal(h.compactions.length, 1);
	assert.equal(h.compactions[0].customInstructions, "keep decisions");
	h.compactions[0].onComplete();
	assert.equal(h.messages.length, 1);
	assert.equal(h.messages[0][1].triggerTurn, true);
	await h.emit("agent_settled");
	assert.equal(h.compactions.length, 1);
});
