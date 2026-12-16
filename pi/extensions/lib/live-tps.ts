export const TPS_UPDATE_MS = 250;
export const TPS_ICON = "󰓅 ";

export function estimateTokens(chars: number, chunks: number): number {
	return Math.max(chunks, chars / 4);
}

export function formatTps(tps: number): string {
	if (!Number.isFinite(tps)) return "0.0";
	return tps < 100 ? tps.toFixed(1) : Math.round(tps).toString();
}

/**
 * Tracks output throughput for one streaming assistant message.
 * Provider-reported output tokens win when available; otherwise tokens are
 * estimated from delta chunks (max of delta count and chars / 4).
 */
export class LiveTpsTracker {
	private startedAt: number | undefined;
	private chars = 0;
	private chunks = 0;
	private providerOutput = 0;

	reset(): void {
		this.startedAt = undefined;
		this.chars = 0;
		this.chunks = 0;
		this.providerOutput = 0;
	}

	start(now: number, initialOutput = 0): void {
		this.reset();
		this.startedAt = now;
		this.observeOutput(initialOutput);
	}

	observeDelta(delta: string, partialOutput = 0): void {
		if (delta.length > 0) {
			this.chars += delta.length;
			this.chunks += 1;
		}
		this.observeOutput(partialOutput);
	}

	observeOutput(output: number | undefined): void {
		if (output !== undefined && output > this.providerOutput) this.providerOutput = output;
	}

	finish(finalOutput: number, now: number): void {
		if (finalOutput > 0) this.providerOutput = finalOutput;
	}

	tokens(): number {
		if (this.providerOutput > 0) return this.providerOutput;
		return estimateTokens(this.chars, this.chunks);
	}

	tps(now: number): number {
		if (this.startedAt === undefined || now <= this.startedAt) return 0;
		const tokens = this.tokens();
		if (tokens <= 0) return 0;
		return tokens / ((now - this.startedAt) / 1000);
	}
}
