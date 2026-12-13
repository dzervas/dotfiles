import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ACTIVITY_POLL_MS, createSessionActivityCheck } from "./lib/session-activity.ts";

const STATUS_KEY = "turn-timer";
const ICON = "󱑒 ";

function formatDuration(ms: number): string {
	const totalSeconds = Math.floor(ms / 1000);
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;

	if (hours > 0) return `${hours}h${minutes}m${seconds}s`;
	if (minutes > 0) return `${minutes}m${seconds}s`;
	return `${seconds}s`;
}

export default function turnTimer(pi: ExtensionAPI) {
	const isWorking = createSessionActivityCheck();
	let totalMs = 0;
	let startedAt: number | undefined;
	let lastDuration: string | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	let uiCtx: ExtensionContext | undefined;

	function update(): void {
		if (!uiCtx) return;
		const now = performance.now();
		if (isWorking(uiCtx)) {
			startedAt ??= now;
		} else if (startedAt !== undefined) {
			totalMs += now - startedAt;
			startedAt = undefined;
		}

		if (startedAt === undefined && totalMs === 0) return;
		const duration = formatDuration(totalMs + (startedAt === undefined ? 0 : now - startedAt));
		if (duration === lastDuration) return;
		lastDuration = duration;
		uiCtx.ui.setStatus(STATUS_KEY, uiCtx.ui.theme.fg("dim", ICON + duration));
	}

	pi.on("session_start", (_event, ctx) => {
		if (!ctx.hasUI) return;
		if (timer) clearInterval(timer);
		uiCtx = ctx;
		lastDuration = undefined;
		update();
		timer = setInterval(update, ACTIVITY_POLL_MS);
		timer.unref?.();
	});

	pi.on("agent_start", update);
	pi.on("agent_settled", update);

	pi.on("session_shutdown", () => {
		if (timer) clearInterval(timer);
		timer = undefined;
		uiCtx?.ui.setStatus(STATUS_KEY, undefined);
		uiCtx = undefined;
		totalMs = 0;
		startedAt = undefined;
		lastDuration = undefined;
	});
}
