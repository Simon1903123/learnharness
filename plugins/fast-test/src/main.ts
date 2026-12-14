import type {
  JsonValue, PluginFrontendContext, PluginProblemEditorHandle, PluginProblemEditorProps, PluginProblemRenderer,
  PluginProblemSubmissionState,
} from "learnharness-plugin-api";
import {
  LETTERS, PROBLEM_TYPE_ID, UNANSWERED, emptyAnswers, readPayload, readResult, scoreTest, unansweredCount,
  type FastTestPayload, type FastTestResult, type FastTestSubmission,
} from "./contract.ts";

type Ui = PluginFrontendContext["ui"];

/** Where the learner was, per problem: collapsing or remounting the dock keeps the place. */
const positions = new Map<string, number>();

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function answersFrom(state: PluginProblemSubmissionState, total: number): number[] {
  if (state.status === "empty") return emptyAnswers(total);
  const value = state.value as { answers?: unknown } | null;
  const list = value && Array.isArray(value.answers) ? value.answers : [];
  return Array.from({ length: total }, (_, i) => (Number.isInteger(list[i]) ? (list[i] as number) : UNANSWERED));
}

function choiceOptions(options: readonly string[]) {
  return options.map((text, i) => ({ key: String(i), letter: LETTERS[i], label: text, markdown: text }));
}

export function mountTestEditor(ui: Ui, container: HTMLElement, props: PluginProblemEditorProps): PluginProblemEditorHandle {
  const doc = container.ownerDocument;
  const { questions } = readPayload(props.input.payload);
  const total = questions.length;
  const signal = props.signal;
  let answers = answersFrom(props.submission, total);
  let index = Math.min(positions.get(props.problemId) ?? 0, total - 1);
  let active = props.active;
  let pendingConfirm: ((ok: boolean) => void) | null = null;

  const root = el(doc, "div", "lh-fast-test");
  const header = el(doc, "div", "lh-fast-test__header");
  const counter = el(doc, "span", "lh-fast-test__counter");
  const progress = el(doc, "span", "lh-fast-test__progress");
  header.append(counter, progress);
  const questionBox = el(doc, "div", "lh-fast-test__question lh-prose");
  const optionsBox = el(doc, "div", "lh-fast-test__options");
  const nav = el(doc, "div", "lh-fast-test__nav");
  const backBox = el(doc, "span"), nextBox = el(doc, "span");
  nav.append(backBox, nextBox);
  const confirmBox = el(doc, "div", "lh-fast-test__confirm");
  confirmBox.hidden = true;
  const confirmText = el(doc, "p", "lh-fast-test__confirm-text");
  const confirmActions = el(doc, "div", "lh-fast-test__confirm-actions");
  const keepBox = el(doc, "span"), finishBox = el(doc, "span");
  confirmActions.append(keepBox, finishBox);
  confirmBox.append(confirmText, confirmActions);
  root.append(header, questionBox, optionsBox, nav, confirmBox);
  container.append(root);

  const publish = () => props.onChange({ status: "ready", value: { answers: [...answers] } satisfies FastTestSubmission as unknown as JsonValue });
  const markdown = ui.mountMarkdown(questionBox, { text: questions[index]!.question }, { signal });
  const optionList = ui.mountOptionList(optionsBox, {
    label: `Question ${index + 1} options`, mode: "single", options: choiceOptions(questions[index]!.options),
    selected: answers[index] === UNANSWERED ? [] : [String(answers[index])],
    onChange(selected) {
      if (!active) return;
      const pick = selected.length ? Number(selected[selected.length - 1]) : UNANSWERED;
      answers = answers.map((value, i) => (i === index ? pick : value));
      publish(); render();
    },
  }, { signal });
  const back = ui.mountButton(backBox, { label: "Back", variant: "outline", size: "sm", onClick: () => go(index - 1) }, { signal });
  const next = ui.mountButton(nextBox, { label: "Next", variant: "outline", size: "sm", onClick: () => go(index + 1) }, { signal });
  const settle = (ok: boolean) => { const resolve = pendingConfirm; pendingConfirm = null; confirmBox.hidden = true; resolve?.(ok); };
  ui.mountButton(keepBox, { label: "Keep answering", variant: "outline", size: "sm", onClick: () => settle(false) }, { signal });
  ui.mountButton(finishBox, { label: "Finish anyway", variant: "default", size: "sm", onClick: () => settle(true) }, { signal });

  function go(target: number) {
    if (target < 0 || target >= total || target === index) return;
    index = target; positions.set(props.problemId, index);
    if (pendingConfirm) settle(false);
    markdown.update({ text: questions[index]!.question });
    render();
  }
  function render() {
    const left = unansweredCount(answers);
    counter.textContent = `Question ${index + 1} / ${total}`;
    progress.textContent = `${total - left} / ${total} answered`;
    optionList.update({
      label: `Question ${index + 1} options`, options: choiceOptions(questions[index]!.options),
      selected: answers[index] === UNANSWERED ? [] : [String(answers[index])], disabled: !active,
    });
    back.update({ disabled: !active || index === 0 });
    next.update({ disabled: !active || index === total - 1 });
  }

  if (props.submission.status !== "ready") publish();
  render();

  const dispose = () => { signal.removeEventListener("abort", dispose); settle(false); root.remove(); };
  signal.addEventListener("abort", dispose, { once: true });

  return {
    update(next) {
      active = next.active;
      if (next.submission.status !== "empty") answers = answersFrom(next.submission, total);
      if (!active && pendingConfirm) settle(false);
      render();
    },
    focus() { optionList.focus(); },
    handleKeyDown(key) {
      // Enter moves on instead of finishing: a stray Enter must never end the test.
      if (key === "Enter") { if (pendingConfirm) settle(true); else go(index + 1); return "handled"; }
      if (key === "Escape" && pendingConfirm) { settle(false); return "handled"; }
      return "pass";
    },
    confirmSubmit() {
      const left = unansweredCount(answers);
      if (left === 0) return true;
      if (pendingConfirm) settle(false);
      confirmText.textContent = `You have ${left} unanswered question${left === 1 ? "" : "s"}. ${left === 1 ? "It counts" : "They count"} as wrong.`;
      confirmBox.hidden = false;
      return new Promise<boolean>(resolve => { pendingConfirm = resolve; });
    },
    dispose,
  };
}

export function mountResults(ui: Ui, container: HTMLElement, payload: FastTestPayload, submission: FastTestSubmission, result: FastTestResult, signal: AbortSignal, headerContainer?: HTMLElement): () => void {
  const doc = container.ownerDocument;
  const root = el(doc, "div", "lh-fast-test-results");
  const badgeHost = headerContainer ?? root;
  const scoreColor = result.score >= 70 ? "var(--color-green-600, #16a34a)" : result.score >= 50 ? "var(--color-amber-600, #d97706)" : "var(--color-red-600, #dc2626)";
  ui.mountBadge(badgeHost, { text: `${result.score} / 100`, color: scoreColor }, { signal });
  const summary = el(doc, "div", "lh-fast-test-results__summary");
  summary.append(
    el(doc, "span", "lh-fast-test-results__score", `Final score: ${result.score} / 100`),
    el(doc, "span", "lh-fast-test-results__counts", `${result.correct} correct · ${result.wrong} wrong · ${result.unanswered} unanswered`),
  );
  root.append(summary);
  const list = el(doc, "ol", "lh-fast-test-results__list");
  payload.questions.forEach((q, i) => {
    const given = submission.answers[i] ?? UNANSWERED;
    const right = given === q.answer;
    const item = el(doc, "li", `lh-fast-test-results__item ${right ? "is-right" : "is-wrong"}`);
    const head = el(doc, "div", "lh-fast-test-results__head");
    head.append(el(doc, "span", "lh-fast-test-results__number", `${i + 1}.`),
      el(doc, "span", "lh-fast-test-results__mark", right ? "✓" : given === UNANSWERED ? "— not answered" : "✗"));
    const questionBox = el(doc, "div", "lh-fast-test-results__question lh-prose");
    const optionsBox = el(doc, "div", "lh-fast-test-results__options");
    item.append(head, questionBox, optionsBox);
    ui.mountMarkdown(questionBox, { text: q.question }, { signal });
    ui.mountAnsweredOptions(optionsBox, {
      label: `Question ${i + 1}`,
      options: q.options.map((text, k) => ({ key: String(k), letter: LETTERS[k], label: text, markdown: text, selected: given === k, correct: k === q.answer })),
    }, { signal });
    if (!right) {
      const why = el(doc, "div", "lh-fast-test-results__why lh-prose");
      item.append(why);
      ui.mountMarkdown(why, { text: `**${LETTERS[q.answer]})** ${q.explanation}` }, { signal });
    }
    list.append(item);
  });
  root.append(list);
  container.append(root);
  const dispose = () => { signal.removeEventListener("abort", dispose); root.remove(); };
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}

export function activate(ctx: PluginFrontendContext): () => void {
  return ctx.registerProblemRenderer({
    id: PROBLEM_TYPE_ID,
    supportedContractVersions: [1],
    dock: { submitLabel: "Finish", thinking: false, enterSubmits: false },
    mountSubmissionEditor(container, props) { return mountTestEditor(ctx.ui, container, props); },
    mountSubmitted(container, props) {
      if (props.signal.aborted) return;
      const payload = readPayload(props.input.payload);
      const value = props.submission as { answers?: unknown } | null;
      const answers = Array.isArray(value?.answers) ? (value.answers as number[]) : emptyAnswers(payload.questions.length);
      const submission = { answers };
      const recorded = props.processing && "result" in props.processing ? readResult(props.processing.result) : null;
      return mountResults(ctx.ui, props.footerContainer ?? container, payload, submission, recorded ?? scoreTest(payload, submission), props.signal, props.headerContainer);
    },
  } satisfies PluginProblemRenderer);
}
