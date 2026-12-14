/**
 * The 1–100 score of open answers (Simone's fork): the pure folds in
 * core/scores, the lesson `score` tool, the practice conclude field, and
 * the confidence the explain dock now records.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Value } from "typebox/value";
import {
	calibrationOf,
	scoreBand,
	scoreContextFor,
	scoreValue,
	sessionScores,
} from "../src/core/scores.ts";
import { buildAnswer, type QuestionData } from "../src/core/question-core.ts";
import type { LhMessage } from "../src/core/native-messages.ts";
import { scoreTool, scoreInputSchema } from "../src/agent/tools/score.ts";
import { concludeInputObject } from "../src/agent/tools/practice.ts";

// ─── tiny transcript builders ────────────────────────────────────────────────

let n = 0;
function call(name: string, args: Record<string, unknown>, id = `c_${++n}`): LhMessage {
	return {
		id: `m_${++n}`,
		role: "assistant",
		content: [{ type: "toolCall", id, name, arguments: args }],
		timestamp: 0,
	} as unknown as LhMessage;
}
function result(toolCallId: string, toolName: string, details: unknown, isError = false): LhMessage {
	return {
		id: `m_${++n}`,
		role: "toolResult",
		toolCallId,
		toolName,
		content: [{ type: "text", text: "" }],
		details,
		isError,
		timestamp: 0,
	} as unknown as LhMessage;
}

describe("score values, bands, calibration", () => {
	it("accepts only integers from 1 to 100", () => {
		assert.equal(scoreValue(1), 1);
		assert.equal(scoreValue(100), 100);
		assert.equal(scoreValue(72), 72);
		for (const bad of [0, 101, 72.5, "72", null, undefined, Number.NaN]) assert.equal(scoreValue(bad), undefined, String(bad));
	});

	it("bands match the doctrine", () => {
		assert.equal(scoreBand(95), "full");
		assert.equal(scoreBand(90), "full");
		assert.equal(scoreBand(89), "good");
		assert.equal(scoreBand(70), "good");
		assert.equal(scoreBand(69), "partial");
		assert.equal(scoreBand(40), "partial");
		assert.equal(scoreBand(39), "wrong");
		assert.equal(scoreBand(1), "wrong");
	});

	it("names only the two informative mismatches", () => {
		assert.equal(calibrationOf(90, 30), "overconfident");
		assert.equal(calibrationOf(70, 49), "overconfident");
		assert.equal(calibrationOf(20, 80), "underconfident");
		assert.equal(calibrationOf(30, 70), "underconfident");
		assert.equal(calibrationOf(90, 90), "calibrated");
		assert.equal(calibrationOf(50, 30), "calibrated");
		assert.equal(calibrationOf(20, 20), "calibrated");
	});
});

describe("session scores and the card context", () => {
	it("folds score calls and scored conclusions, skipping refused calls and dismissals", () => {
		const explain = call("explain", { question: "Why?", correctAnswer: "Because." }, "q1");
		const answer = result("q1", "explain", { kind: "explain", text: "My answer", confidence: 80 });
		const s1 = call("score", { score: 30, reason: "Missed the key step" }, "s1");
		const refused = call("score", { score: 500, reason: "x" }, "s2");
		const refusedResult = result("s2", "score", { problems: ["score must be…"] }, true);
		const c1 = call("conclude", { outcome: "solved", verdict: "ok", score: 90 }, "k1");
		const dismissed = call("conclude", { outcome: "dismissed", score: 50 }, "k2");
		const unscored = call("conclude", { outcome: "movedOn", verdict: "…" }, "k3");
		const messages = [explain, answer, s1, refused, refusedResult, c1, dismissed, unscored];

		assert.deepEqual(sessionScores(messages), [
			{ callId: "s1", score: 30, source: "answer" },
			{ callId: "k1", score: 90, source: "problem" },
		]);

		assert.deepEqual(scoreContextFor(messages, "s1"), { confidence: 80, average: 30, count: 1 });
		assert.deepEqual(scoreContextFor(messages, "k1"), { average: 60, count: 2 });
		assert.equal(scoreContextFor(messages, "s2"), undefined, "a refused call carries no score");
		assert.equal(scoreContextFor(messages, "k2"), undefined, "a dismissal carries no score");
		assert.equal(scoreContextFor(messages, "k3"), undefined, "an unscored conclusion carries no score");
		assert.equal(scoreContextFor(messages, "nope"), undefined);
	});

	it("reads the confidence of the answer being scored, not an older one", () => {
		const m = [
			call("explain", { question: "A" }, "a"),
			result("a", "explain", { kind: "explain", text: "x", confidence: 90 }),
			call("score", { score: 80, reason: "ok" }, "sa"),
			call("recall", { question: "B" }, "b"),
			result("b", "recall", { kind: "explain", text: "y" }),
			call("score", { score: 40, reason: "partial" }, "sb"),
			call("explain", { question: "C" }, "c"),
			result("c", "explain", { kind: "explain", dontKnow: true, confidence: 50 }),
			call("score", { score: 1, reason: "didn't know" }, "sc"),
		];
		assert.equal(scoreContextFor(m, "sa")?.confidence, 90);
		assert.equal(scoreContextFor(m, "sb")?.confidence, undefined, "no stated confidence on B");
		assert.equal(scoreContextFor(m, "sc")?.confidence, undefined, "I don't know carries none");
		assert.deepEqual(
			[scoreContextFor(m, "sa")?.average, scoreContextFor(m, "sb")?.average, scoreContextFor(m, "sc")?.average],
			[80, 60, 40],
			"the running average rounds to an integer",
		);
	});
});

describe("the score tool", () => {
	it("records a valid score and keeps the turn going", async () => {
		const res = await scoreTool.execute("t1", { score: 72, reason: "  Good, missed the nonce  " });
		assert.notEqual(res.isError, true);
		assert.notEqual((res as { terminate?: boolean }).terminate, true, "never ends the turn");
		assert.deepEqual(res.details, { score: 72, reason: "Good, missed the nonce" });
	});

	it("refuses an out-of-range score or an empty reason", async () => {
		const bad = await scoreTool.execute("t2", { score: 0, reason: "" });
		assert.equal(bad.isError, true);
		const text = (bad.content[0] as { text: string }).text;
		assert.match(text, /integer from 1 to 100/);
		assert.match(text, /reason/);
	});

	it("schema: integers 1–100 only; numeric strings are coerced before validation", () => {
		assert.equal(Value.Check(scoreInputSchema, { score: 55, reason: "r" }), true);
		assert.equal(Value.Check(scoreInputSchema, { score: 101, reason: "r" }), false);
		assert.equal(Value.Check(scoreInputSchema, { score: 55.5, reason: "r" }), false);
		const prepared = scoreTool.prepareArguments!({ score: "64", reason: "r" });
		assert.deepEqual(prepared, { score: 64, reason: "r" });
	});
});

describe("practice conclude carries an optional score", () => {
	it("accepts a 1–100 integer score and old calls without one", () => {
		const base = { outcome: "solved", verdict: "ok", rung: null, missClass: null, retest: false };
		assert.equal(Value.Check(concludeInputObject, base), true, "old records stay valid");
		assert.equal(Value.Check(concludeInputObject, { ...base, score: 88 }), true);
		assert.equal(Value.Check(concludeInputObject, { ...base, score: 0 }), false);
		assert.equal(Value.Check(concludeInputObject, { ...base, score: 101 }), false);
	});
});

describe("open answers record a stated confidence", () => {
	const qd: QuestionData = {
		id: "q",
		kind: "explain",
		question: "Explain HMAC",
		mode: "text",
		options: [],
		committedAnswer: "A keyed hash…",
		createdAt: new Date(0).toISOString(),
	};

	it("keeps a clamped integer confidence on an explain answer", () => {
		const a = buildAnswer(qd, { dontKnow: false, values: [], text: "It is a keyed hash", confidence: 79.6 });
		assert.equal(a.confidence, 80);
		assert.equal(a.committed, "A keyed hash…");
		assert.equal(buildAnswer(qd, { dontKnow: false, values: [], text: "x", confidence: 140 }).confidence, 100);
	});

	it("drops it on I don't know, and leaves answers without one untouched", () => {
		assert.equal(buildAnswer(qd, { dontKnow: true, values: [], confidence: 70 }).confidence, undefined);
		assert.equal(buildAnswer(qd, { dontKnow: false, values: [], text: "x" }).confidence, undefined);
	});
});

describe("the home's exam mode", () => {
	it("titles the practice session as an exam simulation with the counts, once", async () => {
		const { examTitle } = await import("../components/home.tsx");
		assert.equal(examTitle("chapters 1-3"), "Exam simulation (10 closed + 5 open): chapters 1-3");
		assert.equal(examTitle("chapters 1-3", 5, 5), "Exam simulation (5 closed + 5 open): chapters 1-3");
		assert.equal(examTitle("  Exam simulation: ch 2 ", 3, 3), "Exam simulation: ch 2");
		assert.equal(examTitle("exam simulation on TLS"), "exam simulation on TLS");
	});

	it("keeps the counts within 0–40 each and 1–40 together", async () => {
		const { clampExamCount } = await import("../components/home.tsx");
		assert.equal(clampExamCount("12", 5), 12);
		assert.equal(clampExamCount("-3", 5), 0);
		assert.equal(clampExamCount("99", 5), 35, "the sheet holds 40");
		assert.equal(clampExamCount("0", 0), 1, "never an empty exam");
		assert.equal(clampExamCount("", 4), 0);
		assert.equal(clampExamCount("7.8", 0), 7);
	});

	it("the practice prompt carries the exam section after the doctrine", async () => {
		const { listSourceSegments } = await import("../src/agent/prompt-segments.ts");
		const paths = listSourceSegments("practice").map((s) => s.path);
		assert.ok(paths.indexOf("practice/20-exam-simulation.md") > paths.indexOf("practice/10-doctrine.md"));
		const { readFileSync } = await import("node:fs");
		const text = readFileSync(new URL("../src/agent/prompts/practice/20-exam-simulation.md", import.meta.url), "utf8");
		assert.match(text, /Exam simulation \(10 closed \+ 5 open\)/);
		assert.match(text, /Everything in the simulation is in English/);
		assert.match(text, /the professor's traps/);
		assert.match(text, /Several right answers, never announced/);
		assert.match(text, /`exam_sheet`/);
		assert.match(text, /score × 30 \/ 100/);
	});
});

describe("the home's Fast Test mode, next to Exam", () => {
	it("titles the practice session as a fast test, once", async () => {
		const { fastTestTitle } = await import("../components/home.tsx");
		assert.equal(fastTestTitle("chapters 1-3"), "Fast test: chapters 1-3");
		assert.equal(fastTestTitle("  Fast test: ch 2 "), "Fast test: ch 2");
		assert.equal(fastTestTitle("fast test on TLS"), "fast test on TLS");
	});

	it("the exam simulation steps aside for a fast test", async () => {
		const { readFileSync } = await import("node:fs");
		const text = readFileSync(new URL("../src/agent/prompts/practice/20-exam-simulation.md", import.meta.url), "utf8");
		assert.match(text, /A fast test is not an exam simulation/);
	});

	it("the Fast test core plugin ships next to Exam sheet and is on by default", async () => {
		const { readFileSync } = await import("node:fs");
		const catalog = JSON.parse(readFileSync(new URL("../core-plugins.json", import.meta.url), "utf8"));
		assert.ok(catalog.includes("fast-test") && catalog.includes("exam-sheet"));
		const { CORE_ENABLED_BY_DEFAULT } = await import("../src/server/plugin-host.ts");
		assert.ok(CORE_ENABLED_BY_DEFAULT.has("fast-test"));
	});
});

describe("the built-in submission path accepts confidence on open answers", () => {
	it("explain keeps it, ask still refuses it", async () => {
		const { validatePluginBuiltinSubmissionAnswer } = await import("../src/core/plugin-submissions.ts");
		const explain: QuestionData = { id: "e", kind: "explain", question: "Why?", mode: "text", options: [], createdAt: new Date(0).toISOString() };
		const req = validatePluginBuiltinSubmissionAnswer(explain, { text: "Because", confidence: 70, images: [] } as never);
		assert.equal(req.confidence, 70);
		const ask: QuestionData = { id: "a", kind: "ask", question: "Which?", mode: "text", options: [], createdAt: new Date(0).toISOString() };
		assert.throws(() => validatePluginBuiltinSubmissionAnswer(ask, { text: "x", confidence: 70, images: [] } as never), /quiz and explain/);
	});
});
