/** Simone's fork: the Fast test plugin's editor and results, with a fake ctx.ui. */
import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import type { PluginProblemEditorProps } from "../src/core/index.ts";
import { mountResults, mountTestEditor } from "../plugins/fast-test/src/main.ts";
import { QUESTION_COUNT, UNANSWERED, type FastTestPayload } from "../plugins/fast-test/src/contract.ts";

const payload: FastTestPayload = { questions: Array.from({ length: QUESTION_COUNT }, (_, i) => ({
  question: `Q${i + 1}`, options: ["a", "b", "c", "d"], answer: i % 4, explanation: `why ${i + 1}`,
})) };

function fakeUi() {
  const mounts: Record<string, any[]> = {};
  const record = (kind: string) => (container: any, props: any) => {
    const entry = { container, props: { ...props } };
    (mounts[kind] ??= []).push(entry);
    if (kind === "mountMarkdown") container.textContent = props.text;
    return { update(next: any) { Object.assign(entry.props, next); if (kind === "mountMarkdown") container.textContent = entry.props.text; }, dispose() {}, focus() {} };
  };
  const ui = new Proxy({}, { get: (_t, kind: string) => record(kind) });
  return { ui: ui as any, mounts };
}

function setup(submission: PluginProblemEditorProps["submission"] = { status: "empty" }) {
  const { document } = parseHTML("<!doctype html><html><body><div id=c></div></body></html>");
  const container = document.getElementById("c") as unknown as HTMLElement;
  const { ui, mounts } = fakeUi();
  const published: any[] = [];
  const controller = new AbortController();
  const handle = mountTestEditor(ui, container, {
    chatId: "c", problemId: `p-${Math.random()}`, contractVersion: 1, signal: controller.signal, active: true, submission,
    input: { statement: "Fast test", mode: "discrimination", modelSolution: "key", payload } as never,
    onChange(state) { published.push(state); },
  });
  const button = (label: string) => mounts.mountButton!.find(entry => entry.props.label === label)!;
  return { container, mounts, published, handle, button, controller };
}

test("publishes a ready empty answer sheet at once and records picks per question", () => {
  const { published, mounts, button, container } = setup();
  assert.deepEqual(published[0], { status: "ready", value: { answers: Array(QUESTION_COUNT).fill(UNANSWERED) } });
  const options = mounts.mountOptionList![0]!;
  assert.deepEqual(options.props.options.map((o: any) => o.letter), ["A", "B", "C", "D"]);
  options.props.onChange(["2"]);
  assert.equal(published.at(-1).value.answers[0], 2);
  assert.match(container.textContent!, /1 \/ 30 answered/);
  assert.equal(button("Back").props.disabled, true);
  button("Next").props.onClick();
  assert.match(container.textContent!, /Question 2 \/ 30/);
  assert.deepEqual(options.props.selected, []);
  options.props.onChange(["1"]);
  button("Back").props.onClick();
  assert.deepEqual(options.props.selected, ["2"]);
  assert.deepEqual(published.at(-1).value.answers.slice(0, 2), [2, 1]);
});

test("Enter moves to the next question instead of finishing", () => {
  const { handle, container } = setup();
  assert.equal(handle.handleKeyDown!("Enter"), "handled");
  assert.match(container.textContent!, /Question 2 \/ 30/);
  assert.equal(handle.handleKeyDown!("Tab"), "pass");
});

test("Finish asks only when questions are unanswered; Keep answering refuses, Finish anyway confirms", async () => {
  const full = setup({ status: "ready", value: { answers: payload.questions.map(q => q.answer) } });
  assert.equal(await full.handle.confirmSubmit!(), true);

  const partial = setup();
  const pending = partial.handle.confirmSubmit!();
  const box = partial.container.querySelector(".lh-fast-test__confirm") as HTMLElement;
  assert.equal(box.hidden, false);
  assert.match(box.textContent!, /You have 30 unanswered questions\. They count as wrong\./);
  partial.button("Keep answering").props.onClick();
  assert.equal(await pending, false);
  assert.equal(box.hidden, true);
  const again = partial.handle.confirmSubmit!();
  partial.button("Finish anyway").props.onClick();
  assert.equal(await again, true);

  const aborted = setup();
  const waiting = aborted.handle.confirmSubmit!();
  aborted.controller.abort();
  assert.equal(await waiting, false);
});

test("the results show the score, every question, and an explanation only under missed ones", () => {
  const { document } = parseHTML("<!doctype html><html><body><div id=c></div><span id=h></span></body></html>");
  const container = document.getElementById("c") as unknown as HTMLElement;
  const header = document.getElementById("h") as unknown as HTMLElement;
  const { ui, mounts } = fakeUi();
  const answers = payload.questions.map(q => q.answer);
  answers[0] = (answers[0]! + 1) % 4; answers[1] = UNANSWERED;
  mountResults(ui, container, payload, { answers }, { total: 30, correct: 28, wrong: 1, unanswered: 1, score: 93, rightQuestions: [] }, new AbortController().signal, header);
  assert.equal(mounts.mountBadge![0]!.props.text, "93 / 100");
  assert.equal(mounts.mountBadge![0]!.container, header);
  assert.match(container.textContent!, /Final score: 93 \/ 100/);
  assert.match(container.textContent!, /28 correct · 1 wrong · 1 unanswered/);
  assert.equal(container.querySelectorAll(".lh-fast-test-results__item").length, 30);
  const whys = [...container.querySelectorAll(".lh-fast-test-results__why")].map(node => node.textContent);
  assert.deepEqual(whys, ["**A)** why 1", "**B)** why 2"]);
  const first = mounts.mountAnsweredOptions![0]!.props.options;
  assert.deepEqual(first.map((o: any) => [o.selected, o.correct]), [[false, true], [true, false], [false, false], [false, false]]);
});

test("the host admits the Fast test type and validates a real pose", async () => {
  const { preparePluginProblemType, createPluginProblemParameters, validatePluginProblemInput } = await import("../src/core/plugin-problems.ts");
  const { activate } = await import("../plugins/fast-test/src/backend.ts");
  let registered: any;
  activate({ registerProblemType(value: any) { registered = value; return () => {}; }, registerInstructions() { return () => {}; } } as never);
  const definition = preparePluginProblemType(registered);
  assert.ok(createPluginProblemParameters(definition));
  const input = { statement: "Fast test: 30 questions on TLS.", mode: "discrimination", modelSolution: "1 A · 2 B", payload };
  const accepted = validatePluginProblemInput(definition, { chatId: "c", input });
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  const short = validatePluginProblemInput(definition, { chatId: "c", input: { ...input, payload: { questions: payload.questions.slice(0, 29) } } });
  assert.equal(short.ok, false);
});
