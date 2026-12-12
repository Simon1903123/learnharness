import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const backend = require("../src/backend.cjs");
const { problemProblems, submissionProblems, gradeSheet, activate, TOOL_NAME } = backend;

const closed = (id, correct, n = 4) => ({
	id, kind: "closed", topic: "CBC", prompt: `Question ${id}`,
	options: ["A", "B", "C", "D", "E", "F", "G", "H"].slice(0, n).map((key) => ({ key, text: `Option ${key}` })),
	correct,
});
const open = (id) => ({ id, kind: "open", topic: "HMAC", prompt: `Explain ${id}` });

describe("problem validation", () => {
	it("accepts a well-formed sheet with one or several right keys", () => {
		assert.deepEqual(problemProblems({ items: [closed("q1", ["A"]), closed("q2", ["A", "C", "D"]), open("q3")] }), []);
	});

	it("refuses duplicate ids, bad keys, empty or unknown correct keys, and options on open items", () => {
		const problems = problemProblems({
			items: [
				closed("q1", []),
				closed("q1", ["Z"]),
				{ ...closed("q3", ["A"]), options: [{ key: "B", text: "x" }, { key: "A", text: "y" }] },
				{ ...open("q4"), options: [{ key: "A", text: "x" }] },
				{ ...open("q5"), correct: ["A"] },
				{ ...closed("q6", ["A", "A"]) },
				{ id: "q7", kind: "essay", topic: "t", prompt: "p" },
			],
		}).join("\n");
		assert.match(problems, /correct must list every right key/);
		assert.match(problems, /used twice/);
		assert.match(problems, /"Z" is not one of the options/);
		assert.match(problems, /must have key "A"/);
		assert.match(problems, /open question has no options/);
		assert.match(problems, /open question has no correct keys/);
		assert.match(problems, /correct lists a key twice/);
		assert.match(problems, /kind must be "closed" or "open"/);
	});

	it("needs at least one item and 2–8 options", () => {
		assert.match(problemProblems({ items: [] }).join(), /at least one question/);
		assert.match(problemProblems({ items: [closed("q1", ["A"], 1)] }).join(), /2–8 options/);
	});
});

describe("submission validation", () => {
	const payload = { items: [closed("q1", ["A"]), open("q2")] };
	it("accepts partial and blank answers", () => {
		assert.deepEqual(submissionProblems(payload, { answers: [] }), []);
		assert.deepEqual(submissionProblems(payload, { answers: [{ id: "q1", selected: ["B", "C"] }, { id: "q2", text: "" }] }), []);
	});
	it("refuses unknown questions, foreign keys and the wrong shape", () => {
		const problems = submissionProblems(payload, {
			answers: [{ id: "zz", text: "x" }, { id: "q1", selected: ["Q"] }, { id: "q2", selected: ["A"] }, { id: "q1", text: "x" }],
		}).join("\n");
		assert.match(problems, /unknown question "zz"/);
		assert.match(problems, /"Q" is not an option/);
		assert.match(problems, /is open: no selected options/);
		assert.match(problems, /answered twice/);
		assert.match(problems, /is closed: no text answer/);
	});
});

describe("grading", () => {
	const payload = { items: [closed("q1", ["A", "C"]), closed("q2", ["B"]), closed("q3", ["D"]), open("q4"), open("q5")] };
	const result = gradeSheet(payload, {
		answers: [
			{ id: "q1", selected: ["C", "A"] },
			{ id: "q2", selected: ["B", "D"] },
			{ id: "q4", text: "HMAC nests two hashes" },
			{ id: "q5", text: "   " },
		],
	});

	it("is right only on the exact set, with informative partial credit", () => {
		const [q1, q2, q3] = result.items;
		assert.deepEqual([q1.exact, q1.score, q1.partial], [true, 100, 100]);
		assert.deepEqual([q2.exact, q2.score, q2.partial], [false, 0, 0], "one right + one wrong pick");
		assert.deepEqual([q3.exact, q3.answered], [false, false]);
		assert.deepEqual(q1.selected, ["A", "C"], "sorted");
	});

	it("summarizes closed results and leaves open items to the agent", () => {
		assert.deepEqual(result.closed, { count: 3, exact: 1, percent: 33 });
		assert.deepEqual(result.open, { count: 2, unanswered: [5] });
		assert.deepEqual(result.unansweredClosed, [3]);
		assert.equal(result.items[3].answered, true);
		assert.equal(result.items[3].score, undefined, "open items are not scored here");
		assert.match(result.note, /grade each one 1–100/);
	});

	it("partial credit floors at zero", () => {
		const r = gradeSheet({ items: [closed("q", ["A", "B"])] }, { answers: [{ id: "q", selected: ["A", "C", "D"] }] });
		assert.equal(r.items[0].partial, 0);
		const half = gradeSheet({ items: [closed("q", ["A", "B"])] }, { answers: [{ id: "q", selected: ["A"] }] });
		assert.equal(half.items[0].partial, 50);
	});
});

describe("activation", () => {
	it("registers the exam_sheet problem type and practice instructions, and unregisters both", () => {
		const calls = [];
		const ctx = {
			registerProblemType(def) { calls.push(["problem", def]); return () => calls.push(["unproblem"]); },
			registerInstructions(def) { calls.push(["instructions", def]); return () => calls.push(["uninstructions"]); },
		};
		const dispose = activate(ctx);
		const def = calls.find((c) => c[0] === "problem")[1];
		assert.equal(def.tool.toolName, TOOL_NAME);
		assert.equal(def.tool.toolName, "exam_sheet");
		assert.deepEqual(calls.find((c) => c[0] === "instructions")[1].agents, ["practice"]);
		const good = { items: [closed("q1", ["A"]), open("q2")] };
		assert.equal(def.validateProblem({ input: { payload: good } }), undefined);
		assert.ok(def.validateProblem({ input: { payload: { items: [] } } }).length > 0);
		const graded = def.processSubmission({ input: { payload: good }, submission: { answers: [{ id: "q1", selected: ["A"] }] }, signal: new AbortController().signal });
		assert.equal(graded.closed.exact, 1);
		dispose();
		assert.ok(calls.some((c) => c[0] === "unproblem") && calls.some((c) => c[0] === "uninstructions"));
	});
});
