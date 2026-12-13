import { compact, estimateTokens, SettingsManager, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { getPrompt } from "./lib/prompts.ts";
import { compactionBudget, formatToolLog, planSquash, squashThreshold, stripToolLog } from "./lib/context-squash.ts";

const MIN_COMPACT_RATIO = 0.5;
const VIRTUAL_MODEL_API = "pi-virtual";

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

export default function contextSquash(pi: ExtensionAPI): void {
	let pendingCompact: { note?: string } | undefined;
	const reset = () => { pendingCompact = undefined; };
	const hideDirectCompact = () => {
		const active = pi.getActiveTools();
		if (active.includes("compact")) pi.setActiveTools(active.filter((name) => name !== "compact"));
	};
	pi.on("session_start", () => {
		reset();
		// Old session transcripts may restore compact's former direct declaration.
		hideDirectCompact();
	});
	pi.on("session_tree", hideDirectCompact);
	pi.on("session_shutdown", reset);

	// Pi commits turn_end edits before testing the threshold for either a tool
	// continuation or a finished run. Let it summarize if the edited context still needs it.
	pi.on("turn_end", (event, ctx) => {
		if (pendingCompact || event.outcome !== "completed" || ctx.signal?.aborted) return;
		const usage = ctx.getContextUsage();
		if (!usage?.tokens || !usage.contextWindow) return;
		const settings = SettingsManager.inMemory(pi.getSettings()).getCompactionSettings(ctx.model);
		if (!settings.enabled || usage.tokens < squashThreshold(usage.contextWindow, settings.reserveTokens)) return;

		const exclude = new Set(event.toolResultEntryIds);
		for (const entry of event.entries) {
			if (entry.type === "context_edit") exclude.add(entry.targetId);
		}
		const edits = planSquash(ctx.sessionManager.getBranch(), exclude, estimateTokens);
		if (edits.length) return { entries: [...event.entries, ...edits] };
	});

	pi.registerTool({
		name: "compact",
		label: "Compact",
		exposure: "codemode",
		description: getPrompt("context-squash", "tool-description"),
		parameters: Type.Object({
			note: Type.Optional(Type.String({ description: getPrompt("context-squash", "note-description") })),
		}),
		async execute(_toolCallId, { note }, _signal, _onUpdate, ctx) {
			const usage = ctx.getContextUsage();
			if (!usage?.tokens || !usage.contextWindow) throw new Error("Context usage is unknown; nothing to compact yet.");
			const ratio = usage.tokens / usage.contextWindow;
			if (ratio < MIN_COMPACT_RATIO) {
				throw new Error(getPrompt("context-squash", "compaction-refused", { usage: percent(ratio) }));
			}
			pendingCompact = { note: note?.trim() || undefined };
			return {
				content: [{ type: "text", text: "Compaction scheduled; the run resumes after it." }],
				details: undefined,
				terminate: true,
			};
		},
	});

	// ctx.compact() aborts the active run, so wait until the run has settled (like the clear tool),
	// then resume with a hidden message since pi never continues after a manual compaction.
	pi.on("agent_settled", (_event, ctx) => {
		if (!pendingCompact) return;
		const { note } = pendingCompact;
		pendingCompact = undefined;
		ctx.compact({
			customInstructions: note,
			onComplete: () =>
				pi.sendMessage(
					{
						customType: "context-squash-resume",
						display: false,
						content: getPrompt("context-squash", "compaction-resume"),
					},
					{ triggerTurn: true },
				),
			onError: (error) => ctx.ui.notify(`Compaction failed: ${error.message}`, "error"),
		});
	});

	pi.on("session_before_compact", async (event, ctx) => {
		const model = ctx.model;
		if (!model || model.api === VIRTUAL_MODEL_API) return;
		const { preparation, branchEntries, customInstructions, signal } = event;
		try {
			const result = await compact(
				{ ...preparation, previousSummary: preparation.previousSummary && stripToolLog(preparation.previousSummary) },
				model,
				undefined,
				undefined,
				customInstructions,
				signal,
				pi.getThinkingLevel(),
				(requestModel, context, options) => ctx.modelRegistry.streamSimple(requestModel, context, options),
			);
			const budget =
				compactionBudget(preparation.settings.reserveTokens, model.maxTokens, model.contextWindow) -
				Math.ceil(result.summary.length / 4);
			const log = formatToolLog(branchEntries, preparation.firstKeptEntryId, budget);
			return { compaction: log ? { ...result, summary: `${result.summary}\n\n${log}` } : result };
		} catch (error) {
			if (signal.aborted) return { cancel: true };
			ctx.ui.notify(`Tool-log compaction failed, using pi's default: ${(error as Error).message}`, "warning");
			return;
		}
	});
}
