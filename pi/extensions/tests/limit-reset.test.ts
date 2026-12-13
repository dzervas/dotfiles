import assert from "node:assert/strict";
import test from "node:test";
import {
	parseCompactDuration,
	parseResetFromErrorBody,
	parseResetFromText,
	parseRetryAfter,
} from "../lib/limit-reset.ts";

const CPA_ERROR =
	'cpa API error (429): {"code":"model_cooldown","last_upstream_error":"usage_limit_reached: The usage limit has been reached","message":"All credentials for model gpt-6.3-astra are cooling down (last error: usage_limit_reached: The usage limit has been reached)","model":"gpt-6.3-astra","reset_seconds":5239,"reset_time":"1h27m18s"}';

const NOW = 1_700_000_000_000;

test("cpa reset_seconds becomes an absolute deadline", () => {
	const resetAt = parseResetFromErrorBody(CPA_ERROR, NOW);
	assert.equal(resetAt, NOW + 5239 * 1000);
});

test("cpa reset_time becomes an absolute deadline", () => {
	const resetAt = parseResetFromErrorBody('{"reset_time":"1h27m18s"}', NOW);
	assert.equal(resetAt, NOW + 5238 * 1000);
});

test("compact durations parse hours, minutes, and seconds", () => {
	assert.equal(parseCompactDuration("1h27m18s"), 5238 * 1000);
	assert.equal(parseCompactDuration("45s"), 45 * 1000);
	assert.equal(parseCompactDuration("2h"), 7200 * 1000);
	assert.equal(parseCompactDuration("nonsense"), undefined);
});

test("plain error text reset hints still parse", () => {
	assert.equal(parseResetFromText("try again in 45s", NOW), NOW + 45 * 1000);
	assert.equal(parseResetFromText("resets in ~3h", NOW), NOW + 3 * 3600 * 1000);
	assert.equal(parseResetFromText("no reset info", NOW), undefined);
});

test("retry-after headers parse as seconds or HTTP dates", () => {
	assert.equal(parseRetryAfter({ "retry-after": "60" }, NOW), NOW + 60 * 1000);
	const date = new Date(NOW + 120_000).toISOString();
	assert.equal(parseRetryAfter({ "Retry-After": date }, NOW), NOW + 120_000);
	assert.equal(parseRetryAfter({}, NOW), undefined);
});

test("a 429 body with no reset info yields no deadline", () => {
	assert.equal(parseResetFromErrorBody('{"message":"Usage limit reached."}', NOW), undefined);
});

