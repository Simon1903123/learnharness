import assert from "node:assert/strict";
import { test } from "node:test";
import { Compile } from "typebox/compile";
import type { PluginBackendContext, PluginProblemTypeDefinition } from "learnharness-plugin-api";
import { activate } from "../src/backend.ts";
import {
  QUESTION_COUNT, UNANSWERED, practiceInstructions, problemDefinition, readResult, scoreTest, unansweredCount, validateQuestions,
  type FastTestPayload,
} from "../src/contract.ts";

const question = (i: number) => ({
  question: `Question ${i + 1}?`,
  options: [`a${i}`, `b${i}`, `c${i}`, `d${i}`],
  answer: i % 4,
  explanation: `Because ${i}.`,
});
const payload: FastTestPayload = { questions: Array.from({ length: QUESTION_COUNT }, (_, i) => question(i)) };
const problemSchema = Compile(problemDefinition.problemSchema);
const submissionSchema = Compile(problemDefinition.submissionSchema);

test("registers one practice problem type and practice-only instructions, with cleanup", async () => {
  const calls: unknown[] = [];
  const cleanup = activate({
    registerProblemType(value) { calls.push(value); return () => { calls.push("problem disposed"); }; },
    registerInstructions(value) { calls.push(value); return () => { calls.push("instructions disposed"); }; },
  } as PluginBackendContext);
  const registered = calls[0] as PluginProblemTypeDefinition;
  assert.equal(registered.tool.toolName, "fast_test");
  assert.deepEqual(calls[1], { agents: ["practice"], text: practiceInstructions });
  const input = { statement: "Fast test", mode: "discrimination" as const, modelSolution: "1 A", payload };
  assert.deepEqual(registered.validateProblem?.({ chatId: "c", contractVersion: 1, input } as never), []);
  const answers = payload.questions.map(q => q.answer);
  answers[0] = (answers[0]! + 1) % 4; answers[1] = UNANSWERED;
  const processed = await registered.processSubmission?.({ chatId: "c", contractVersion: 1, problemId: "p", input, submission: { answers }, thinking: "", signal: new AbortController().signal } as never);
  assert.deepEqual(processed, { total: 30, correct: 28, wrong: 1, unanswered: 1, score: 93, rightQuestions: Array.from({ length: 28 }, (_, i) => i + 3) });
  assert.deepEqual(registered.validateSubmission?.({ chatId: "c", contractVersion: 1, problemId: "p", input, submission: { answers: [0] } } as never), ["A fast test submission needs exactly 30 answers."]);
  cleanup();
  assert.deepEqual(calls.slice(2), ["instructions disposed", "problem disposed"]);
});

test("the schema demands exactly 30 questions of 4 options", () => {
  assert.equal(problemSchema.Check(payload), true);
  assert.equal(problemSchema.Check({ questions: payload.questions.slice(1) }), false);
  assert.equal(problemSchema.Check({ questions: [{ ...question(0), options: ["a", "b", "c"] }, ...payload.questions.slice(1)] }), false);
  assert.equal(problemSchema.Check({ questions: [{ ...question(0), answer: 4 }, ...payload.questions.slice(1)] }), false);
  assert.equal(submissionSchema.Check({ answers: [UNANSWERED, 0, 3] }), true);
  assert.equal(submissionSchema.Check({ answers: [4] }), false);
});

test("problem validation refuses duplicate options and all/none of the above", () => {
  const bad = structuredClone(payload);
  bad.questions[2]!.options = ["x", "X ", "y", "z"];
  bad.questions[5]!.options[3] = "None of the above";
  assert.deepEqual(validateQuestions(bad), [
    "question 3: the 4 options must be different",
    'question 6: no "all/none of the above" options',
  ]);
  assert.deepEqual(validateQuestions({ questions: payload.questions.slice(0, 10) }), ["exactly 30 questions are required (got 10)"]);
});

test("the score is correct / total × 100, rounded, never below 1", () => {
  const all = payload.questions.map(q => q.answer);
  assert.equal(scoreTest(payload, { answers: all }).score, 100);
  const none = all.map(() => UNANSWERED);
  assert.deepEqual(scoreTest(payload, { answers: none }), { total: 30, correct: 0, wrong: 0, unanswered: 30, score: 1, rightQuestions: [] });
  const half = all.map((a, i) => (i < 15 ? a : (a + 1) % 4));
  assert.deepEqual(scoreTest(payload, { answers: half }), { total: 30, correct: 15, wrong: 15, unanswered: 0, score: 50, rightQuestions: Array.from({ length: 15 }, (_, i) => i + 1) });
  const twenty = all.map((a, i) => (i < 20 ? a : UNANSWERED));
  assert.equal(scoreTest(payload, { answers: twenty }).score, 67);
  assert.equal(unansweredCount(twenty), 10);
  assert.deepEqual(readResult({ total: 30, correct: 20, wrong: 0, unanswered: 10, score: 67, rightQuestions: [1, 2] }), { total: 30, correct: 20, wrong: 0, unanswered: 10, score: 67, rightQuestions: [1, 2] });
  assert.equal(readResult({ score: "67" }), null);
});

test("the instructions draw over the whole material with exam_plan, record the slots and conclude with the recorded score", () => {
  assert.match(practiceInstructions, /starts with "Fast test"/);
  assert.match(practiceInstructions, /ONE fast_test problem/);
  assert.match(practiceInstructions, /score = exactly the recorded score/);
  assert.match(practiceInstructions, /closed 30, open 0/);
  assert.match(practiceInstructions, /exam_record_scores/);
  assert.match(practiceInstructions, /100 for a slot whose number is in rightQuestions, 1 for every other slot/);
  assert.match(practiceInstructions, /NOT an exam simulation/);
});
