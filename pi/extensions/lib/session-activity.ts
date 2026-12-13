import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { installSubagentLivenessHost } from "./subagent-liveness.ts";
import { terminalActivity } from "./terminal-progress.ts";

// Detached/nested children and background jobs may change state without a Pi event.
export const ACTIVITY_POLL_MS = 250;

export function createSessionActivityCheck(): (ctx: ExtensionContext) => boolean {
	const childState = installSubagentLivenessHost();
	return (ctx) => !ctx.isIdle() || terminalActivity.isActive() || childState(ctx.sessionManager.getSessionId()) === "active";
}
