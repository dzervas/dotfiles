/**
 * limit-reset — parse provider usage-limit reset info into an absolute epoch ms.
 *
 * `retry-after` headers are handled by the extension. Error bodies also carry a
 * reset: cpa reports `reset_seconds` and `reset_time` in its 429 JSON body, and
 * other providers may say "try again in 45s". Anchor the result at the moment
 * the error is parsed so re-scheduling doesn't slide the reset later.
 */

/** Parse a compact duration like "1h27m18s" or "45s". */
export function parseCompactDuration(value: string): number | undefined {
	let total = 0;
	let matched = false;
	for (const match of value.matchAll(/(\d+)\s*(h|m|s)/gi)) {
		const amount = Number(match[1]);
		if (!Number.isFinite(amount)) continue;
		const unit = match[2].toLowerCase();
		total += amount * (unit === "h" ? 3600_000 : unit === "m" ? 60_000 : 1000);
		matched = true;
	}
	return matched ? total : undefined;
}

/** Parse a `retry-after` header (seconds or HTTP date) into an absolute epoch ms. */
export function parseRetryAfter(headers: Record<string, string>, now = Date.now()): number | undefined {
	const raw = headers["retry-after"] ?? headers["Retry-After"];
	if (!raw) return undefined;
	const seconds = Number(raw);
	if (Number.isFinite(seconds)) return now + seconds * 1000;
	const date = Date.parse(raw);
	return Number.isNaN(date) ? undefined : date;
}

/**
 * Parse cpa-style reset fields from the 429 error body.
 * `reset_seconds` is a countdown from the response; `reset_time` is a duration.
 */
export function parseResetFromErrorBody(text: string | undefined, now = Date.now()): number | undefined {
	if (!text) return undefined;
	const seconds = text.match(/"reset_seconds"\s*:\s*"?(\d+(?:\.\d+)?)"?/);
	if (seconds) {
		const value = Number(seconds[1]);
		if (Number.isFinite(value)) return now + value * 1000;
	}
	const label = text.match(/"reset_time"\s*:\s*"([^"]+)"/);
	if (label) {
		const duration = parseCompactDuration(label[1]);
		if (duration !== undefined) return now + duration;
	}
	return undefined;
}

/** Best-effort "resets in ~3h" / "try again in 45s" parsing from error text. */
export function parseResetFromText(text: string | undefined, now = Date.now()): number | undefined {
	if (!text) return undefined;
	const match = text.match(/(?:resets?|try again|retry)\s+(?:in|after)\s+~?\s*(\d+)\s*(h|hours?|m|mins?|minutes?|s|secs?|seconds?)/i);
	if (!match) return undefined;
	const value = Number(match[1]);
	if (!Number.isFinite(value)) return undefined;
	const unit = match[2].toLowerCase();
	const factor = unit.startsWith("h") ? 3600_000 : unit.startsWith("m") ? 60_000 : 1000;
	return now + value * factor;
}

