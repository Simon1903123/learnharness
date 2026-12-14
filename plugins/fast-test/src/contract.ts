import type { PluginProblemTypeDefinition } from "learnharness-plugin-api";

export const PROBLEM_TYPE_ID = "fast-test";
export const QUESTION_COUNT = 30;
export const OPTION_COUNT = 4;
export const LETTERS = ["A", "B", "C", "D"] as const;
/** The submission's marker for a question left without an answer. */
export const UNANSWERED = -1;

export interface FastTestQuestion {
  question: string;
  options: string[];
  /** Index of the one right option, 0–3 (A–D). */
  answer: number;
  /** One short sentence: why the right option is right. Shown only under missed questions. */
  explanation: string;
}
export interface FastTestPayload { questions: FastTestQuestion[] }
export interface FastTestSubmission { answers: number[] }
export interface FastTestResult {
  total: number;
  correct: number;
  wrong: number;
  unanswered: number;
  /** 1–100: correct / total × 100, rounded; never below 1. */
  score: number;
  /** 1-based numbers of the questions answered right (feeds exam_record_scores). */
  rightQuestions: number[];
}

const nonblank = { type: "string", pattern: "\\S" } as const;

export const problemDefinition = {
  id: PROBLEM_TYPE_ID,
  label: "Fast test",
  contractVersion: 1,
  tool: {
    toolName: "fast_test",
    description:
      `Pose a whole fast test at once: exactly ${QUESTION_COUNT} closed questions, each with ${OPTION_COUNT} options (A–D), exactly one right, ` +
      "and a one-sentence explanation of the right answer. The learner moves back and forth between the questions and submits ONCE with Finish; " +
      "the submission arrives with the recorded score. With attached material, draw the questions with exam_plan (closed 30, open 0) first and write question k from slot k. " +
      "After the submission, record the slot scores with exam_record_scores, then call conclude with the recorded score. Put the answer key in modelSolution.",
  },
  problemSchema: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        minItems: QUESTION_COUNT,
        maxItems: QUESTION_COUNT,
        description: `Exactly ${QUESTION_COUNT} questions, in the order the learner sees them.`,
        items: {
          type: "object",
          properties: {
            question: { ...nonblank, description: "The question (Markdown + LaTeX), self-contained. Never 'all/none of the above'." },
            options: {
              type: "array",
              minItems: OPTION_COUNT,
              maxItems: OPTION_COUNT,
              items: { ...nonblank, description: "One option's text, WITHOUT its letter (the app adds A)–D))." },
              description: `Exactly ${OPTION_COUNT} options, one right; every distractor the answer of a specific wrong model.`,
            },
            answer: { type: "integer", minimum: 0, maximum: OPTION_COUNT - 1, description: "Index of the right option: 0 = A, 1 = B, 2 = C, 3 = D." },
            explanation: { ...nonblank, description: "ONE short sentence (at most ~25 words): why the right option is right. Shown only if the learner misses it." },
          },
          required: ["question", "options", "answer", "explanation"],
          additionalProperties: false,
        },
      },
    },
    required: ["questions"],
    additionalProperties: false,
  },
  submissionSchema: {
    type: "object",
    properties: {
      answers: {
        type: "array",
        items: { type: "integer", minimum: UNANSWERED, maximum: OPTION_COUNT - 1 },
        description: "One entry per question: the chosen option index, or -1 when left unanswered.",
      },
    },
    required: ["answers"],
    additionalProperties: false,
  },
} satisfies PluginProblemTypeDefinition;

export const practiceInstructions = `# Fast test

When the learner's opening message starts with "Fast test" (the home's Fast Test mode), or he asks for a fast test in his own words, the session is a fast test — NOT an exam simulation. It replaces the doctrine's one-problem-at-a-time flow, the hint ladder and the retest rule for this session; the accuracy contract, LaTeX and formatting still apply.

Everything in the fast test is in English, whatever language he writes in or the material is in.

## Drawing the questions over ALL of his material

- **With files, always \`exam_plan\`.** Call it FIRST with EVERY PDF/notes file he attached that is course material, closed ${QUESTION_COUNT}, open 0. It reads the files whole, splits them into sections and returns ${QUESTION_COUNT} slots spread over all the material (sections asked before less likely, his weak sections more likely). Write question k from slot k only: its excerpt's facts, its trap patterns, the slot order as the question order. Never add, drop, reorder or re-topic a slot; a "second visit" slot asks about a different point of the same section. Do NOT dispatch a \`pdf\` job and do NOT pick topics yourself — the plan is the coverage guarantee. Keep its planId.
- Past exams or the professor's exercises are style, not content: never pass them to \`exam_plan\`.
- **Without files** (a topic in words), spread the ${QUESTION_COUNT} questions evenly over the topic's whole syllabus yourself. If his opening gives no material or topic at all, ask him once, in one line, what the test covers — the only question you may ask.

## Posing it

Pose ONE fast_test problem — never the plain problem tool, never \`exam_sheet\` — with:
- statement: one line, "Fast test: ${QUESTION_COUNT} questions on <topic>. Move with Back / Next; your score comes when you press Finish."
- mode: discrimination. target: the proposition ids when the material is in the map, otherwise omit it.
- payload.questions: exactly ${QUESTION_COUNT} closed questions, each with exactly ${OPTION_COUNT} options and EXACTLY ONE right — this is a single-answer test, so the "several right answers" trap does not apply here; every other trap pattern of the slot does (options that differ by one detail, quick calculations, invented or obsolete distractors, a construction that looks right but is broken).
- modelSolution: the answer key on one line, like "1 B · 2 D · 3 A · …".

The questions: exam difficulty — what a demanding professor would ask — never trivia, never beyond the material. Every distractor is the answer of a specific wrong model, with the same length and register as the right option. No "all of the above" / "none of the above". Spread the right letter roughly evenly over A–D. Options carry no letters (the app adds them). Never show section names or numbers. explanation: one short sentence saying why the right option is right — shown only under the questions he misses. Commit everything before posing; never change it afterwards.

## While he works

He answers in any order and submits once, with Finish. No hints. If he writes to you during the test, answer only questions about the WORDING, in one line, without content.

## The end

His submission arrives with a recorded observation: total, correct, wrong, unanswered, score and rightQuestions (the numbers of the questions he got right). Then, in this order:
1. If the questions came from \`exam_plan\`, call \`exam_record_scores\` with the planId and every slot's score: 100 for a slot whose number is in rightQuestions, 1 for every other slot (wrong or unanswered).
2. Call conclude: score = exactly the recorded score; outcome = solved when the score is 70 or more, otherwise surrendered; rung null; missClass null; retest false; verdict one line, "<correct> correct, <wrong> wrong, <unanswered> unanswered out of <total>."

Then end the turn with at most one line of coverage (how many sections of his material have been asked so far) and nothing else: the app already shows him every question, his answer, the right one and the explanations. Pose another fast test only when he asks for one.`;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Narrow a saved payload without trusting a schema brand. */
export function readPayload(payload: unknown): FastTestPayload {
  if (!isObject(payload) || !Array.isArray(payload.questions) || payload.questions.length === 0) throw new Error("Fast test questions are unavailable.");
  const questions = payload.questions.map((item, index) => {
    if (!isObject(item) || typeof item.question !== "string" || typeof item.explanation !== "string" || !Array.isArray(item.options)
      || item.options.length !== OPTION_COUNT || !item.options.every(option => typeof option === "string")
      || !Number.isInteger(item.answer) || (item.answer as number) < 0 || (item.answer as number) >= OPTION_COUNT) {
      throw new Error(`Fast test question ${index + 1} is invalid.`);
    }
    return { question: item.question, options: item.options as string[], answer: item.answer as number, explanation: item.explanation };
  });
  return { questions };
}

export function readSubmission(submission: unknown, total: number): FastTestSubmission {
  if (!isObject(submission) || !Array.isArray(submission.answers) || submission.answers.length !== total
    || !submission.answers.every(answer => Number.isInteger(answer) && answer >= UNANSWERED && answer < OPTION_COUNT)) {
    throw new Error(`A fast test submission needs exactly ${total} answers.`);
  }
  return { answers: submission.answers as number[] };
}

/** Problem checks the schema cannot express: distinct options, a non-degenerate key. */
export function validateQuestions(payload: unknown): string[] {
  let questions: FastTestQuestion[];
  try { questions = readPayload(payload).questions; } catch (error) { return [(error as Error).message]; }
  const errors: string[] = [];
  if (questions.length !== QUESTION_COUNT) errors.push(`exactly ${QUESTION_COUNT} questions are required (got ${questions.length})`);
  questions.forEach((q, i) => {
    const seen = new Set(q.options.map(option => option.trim().toLowerCase()));
    if (seen.size !== q.options.length) errors.push(`question ${i + 1}: the ${OPTION_COUNT} options must be different`);
    if (q.options.some(option => /^\s*(all|none) of the above\b/i.test(option))) errors.push(`question ${i + 1}: no "all/none of the above" options`);
  });
  return errors;
}

export function emptyAnswers(total: number): number[] {
  return Array.from({ length: total }, () => UNANSWERED);
}

export function unansweredCount(answers: readonly number[]): number {
  return answers.filter(answer => answer === UNANSWERED).length;
}

/** The deterministic grade: no model judgment involved. */
export function scoreTest(payload: FastTestPayload, submission: FastTestSubmission): FastTestResult {
  const total = payload.questions.length;
  let unanswered = 0;
  const rightQuestions: number[] = [];
  payload.questions.forEach((q, i) => {
    const given = submission.answers[i];
    if (given === UNANSWERED || given === undefined) unanswered++;
    else if (given === q.answer) rightQuestions.push(i + 1);
  });
  const correct = rightQuestions.length;
  const wrong = total - correct - unanswered;
  return { total, correct, wrong, unanswered, score: Math.max(1, Math.round((correct * 100) / total)), rightQuestions };
}

export function readResult(value: unknown): FastTestResult | null {
  if (!isObject(value)) return null;
  const keys = ["total", "correct", "wrong", "unanswered", "score"] as const;
  if (!keys.every(key => Number.isSafeInteger(value[key]))) return null;
  const rightQuestions = Array.isArray(value.rightQuestions) && value.rightQuestions.every(n => Number.isSafeInteger(n)) ? value.rightQuestions as number[] : [];
  return { total: value.total as number, correct: value.correct as number, wrong: value.wrong as number, unanswered: value.unanswered as number, score: value.score as number, rightQuestions };
}
