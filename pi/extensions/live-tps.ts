import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	formatTps,
	LiveTpsTracker,
	TPS_ICON,
	TPS_UPDATE_MS,
} from "./lib/live-tps.ts";

// Pi sorts extension statuses by key before rendering the bottom bar.
const STATUS_KEY = "zz-tps";

export default function liveTps(pi: ExtensionAPI): void {
	const tracker = new LiveTpsTracker();
	let uiCtx: ExtensionContext | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	let lastText: string | undefined;

	function stopTimer(): void {
		if (timer) clearInterval(timer);
		timer = undefined;
	}

	function setStatus(ctx: ExtensionContext, text: string | undefined): void {
		if (text === lastText) return;
		lastText = text;
		ctx.ui.setStatus(
			STATUS_KEY,
			text === undefined ? undefined : ctx.ui.theme.fg("dim", text),
		);
	}

	function update(): void {
		if (!uiCtx) return;
		const tps = tracker.tps(performance.now());
		if (tracker.tokens() <= 0 || tps <= 0) {
			setStatus(uiCtx, undefined);
			return;
		}
		setStatus(uiCtx, `${TPS_ICON}${formatTps(tps)} tps`);
	}

	function startTimer(): void {
		stopTimer();
		timer = setInterval(update, TPS_UPDATE_MS);
		timer.unref?.();
	}

	pi.on("session_start", (_event, ctx) => {
		if (!ctx.hasUI) return;
		stopTimer();
		uiCtx = ctx;
		tracker.reset();
		lastText = undefined;
	});

	pi.on("message_start", (event) => {
		if (!uiCtx || event.message.role !== "assistant") return;
		const output = event.message.usage.output ?? 0;
		tracker.start(performance.now(), output);
		setStatus(uiCtx, undefined);
		startTimer();
	});

	pi.on("message_update", (event) => {
		if (!uiCtx || event.message.role !== "assistant") return;
		const output = event.message.usage.output ?? 0;
		const streamEvent = event.assistantMessageEvent;
		if (
			streamEvent.type === "text_delta" ||
			streamEvent.type === "thinking_delta" ||
			streamEvent.type === "toolcall_delta"
		) {
			tracker.observeDelta(streamEvent.delta, output);
		} else {
			tracker.observeOutput(output);
		}
	});

	pi.on("message_end", (event) => {
		if (!uiCtx || event.message.role !== "assistant") return;
		const output = event.message.usage.output ?? 0;
		stopTimer();
		tracker.finish(output, performance.now());
		update();
	});

	pi.on("session_shutdown", () => {
		stopTimer();
		if (uiCtx) setStatus(uiCtx, undefined);
		uiCtx = undefined;
		tracker.reset();
	});
}
