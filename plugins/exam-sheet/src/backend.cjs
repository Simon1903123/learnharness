"use strict";
/**
 * Exam sheet (Simone's fork) — a practice problem type that holds a WHOLE
 * mock exam: N closed questions (checkboxes, one or more right answers,
 * never saying how many) and M open questions, answered in one go and
 * submitted once. Closed items are graded here, instantly and without a
 * model; open items are graded by the practice agent after submission.
 *
 * Plain CommonJS, no dependencies: the build copies it as-is.
 */

const TYPE_ID = "exam-sheet";
const TOOL_NAME = "exam_sheet";
const CONTRACT_VERSION = 1;
const KEYS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const MAX_ITEMS = 40;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

const optionSchema = {
	type: "object",
	properties: {
		key: { type: "string", pattern: "^[A-H]$", description: "Option letter, A to H, in order." },
		text: { type: "string", pattern: "\\S", description: "Option text (Markdown). Same length, grain and register as the other options." },
	},
	required: ["key", "text"],
	additionalProperties: false,
};

const itemSchema = {
	type: "object",
	properties: {
		id: { type: "string", pattern: "^[A-Za-z0-9_-]{1,32}$", description: "Short unique id, e.g. q1, q2…" },
		kind: { type: "string", enum: ["closed", "open"], description: "closed = options with checkboxes; open = written answer." },
		prompt: { type: "string", pattern: "\\S", description: "The question (Markdown). Do NOT say how many options are right." },
		topic: { type: "string", pattern: "\\S", description: "Short topic label for the results table, e.g. 'CBC mode', 'RADIUS'." },
		options: { type: "array", items: optionSchema, description: "closed only: 2–8 options keyed A, B, C… in order." },
		correct: { type: "array", items: { type: "string", pattern: "^[A-H]$" }, description: "closed only: EVERY right key — one or more. Hidden from the learner." },
	},
	required: ["id", "kind", "prompt", "topic"],
	additionalProperties: false,
};

const problemSchema = {
	type: "object",
	properties: {
		items: {
			type: "array",
			minItems: 1,
			maxItems: MAX_ITEMS,
			items: itemSchema,
			description: "Every question of the exam, in the order the learner answers them.",
		},
	},
	required: ["items"],
	additionalProperties: false,
};

const answerSchema = {
	type: "object",
	properties: {
		id: { type: "string" },
		selected: { type: "array", items: { type: "string" } },
		text: { type: "string" },
	},
	required: ["id"],
	additionalProperties: false,
};

const submissionSchema = {
	type: "object",
	properties: { answers: { type: "array", items: answerSchema } },
	required: ["answers"],
	additionalProperties: false,
};

function itemsOf(payload) {
	return payload && Array.isArray(payload.items) ? payload.items : [];
}

/** Cross-field checks the schema cannot express. Returns readable problems. */
function problemProblems(payload) {
	const problems = [];
	const items = itemsOf(payload);
	if (items.length === 0) problems.push("items must list at least one question.");
	const seen = new Set();
	items.forEach((item, index) => {
		const where = `items[${index}] (${item && item.id ? item.id : "no id"})`;
		if (!item || typeof item !== "object") { problems.push(`${where} must be an object.`); return; }
		if (!ID_PATTERN.test(String(item.id))) problems.push(`${where}: id must be 1–32 letters, digits, - or _.`);
		else if (seen.has(item.id)) problems.push(`${where}: id "${item.id}" is used twice — ids must be unique.`);
		seen.add(item.id);
		if (item.kind === "closed") {
			const options = Array.isArray(item.options) ? item.options : [];
			if (options.length < 2 || options.length > KEYS.length) problems.push(`${where}: a closed question needs 2–8 options.`);
			options.forEach((option, i) => {
				if (!option || option.key !== KEYS[i]) problems.push(`${where}: option ${i + 1} must have key "${KEYS[i]}" (keys run A, B, C… in order).`);
			});
			const keys = new Set(options.map((o) => o && o.key));
			const correct = Array.isArray(item.correct) ? item.correct : [];
			if (correct.length === 0) problems.push(`${where}: correct must list every right key (at least one).`);
			if (new Set(correct).size !== correct.length) problems.push(`${where}: correct lists a key twice.`);
			for (const key of correct) if (!keys.has(key)) problems.push(`${where}: correct key "${key}" is not one of the options.`);
		} else if (item.kind === "open") {
			if (item.options !== undefined) problems.push(`${where}: an open question has no options.`);
			if (item.correct !== undefined) problems.push(`${where}: an open question has no correct keys — its model answer goes into modelSolution.`);
		} else {
			problems.push(`${where}: kind must be "closed" or "open".`);
		}
	});
	return problems;
}

/** Submission checks: every answer refers to an item, in that item's shape. */
function submissionProblems(payload, submission) {
	const problems = [];
	const byId = new Map(itemsOf(payload).map((item) => [item.id, item]));
	const answers = submission && Array.isArray(submission.answers) ? submission.answers : null;
	if (!answers) return ["answers must be a list."];
	const seen = new Set();
	for (const answer of answers) {
		const item = answer && byId.get(answer.id);
		if (!item) { problems.push(`answer for unknown question "${answer && answer.id}".`); continue; }
		if (seen.has(answer.id)) problems.push(`question "${answer.id}" is answered twice.`);
		seen.add(answer.id);
		if (item.kind === "closed") {
			if (answer.text !== undefined) problems.push(`question "${answer.id}" is closed: no text answer.`);
			const keys = new Set(item.options.map((o) => o.key));
			const selected = Array.isArray(answer.selected) ? answer.selected : [];
			if (new Set(selected).size !== selected.length) problems.push(`question "${answer.id}": an option is selected twice.`);
			for (const key of selected) if (!keys.has(key)) problems.push(`question "${answer.id}": "${key}" is not an option.`);
		} else {
			if (answer.selected !== undefined) problems.push(`question "${answer.id}" is open: no selected options.`);
			if (answer.text !== undefined && typeof answer.text !== "string") problems.push(`question "${answer.id}": text must be a string.`);
		}
	}
	return problems;
}

/**
 * Grade the closed items. A closed item is RIGHT only when the selected set
 * equals the correct set exactly (the strict reading of "select all that
 * apply"); `partial` is the informative partial credit
 * (right picks − wrong picks) / right keys, floored at 0, in percent.
 */
function gradeSheet(payload, submission) {
	const answers = new Map(
		(submission && Array.isArray(submission.answers) ? submission.answers : []).map((a) => [a.id, a]),
	);
	const items = itemsOf(payload).map((item, index) => {
		const answer = answers.get(item.id);
		const number = index + 1;
		if (item.kind === "closed") {
			const selected = answer && Array.isArray(answer.selected) ? [...answer.selected].sort() : [];
			const correct = [...item.correct].sort();
			const hits = selected.filter((k) => correct.includes(k)).length;
			const wrong = selected.length - hits;
			const exact = selected.length === correct.length && hits === correct.length;
			const partial = Math.max(0, Math.round(((hits - wrong) / correct.length) * 100));
			return { number, id: item.id, kind: "closed", topic: item.topic, selected, correct, exact, partial, answered: selected.length > 0, score: exact ? 100 : 0 };
		}
		const text = answer && typeof answer.text === "string" ? answer.text : "";
		return { number, id: item.id, kind: "open", topic: item.topic, answered: /\S/.test(text), characters: text.length };
	});
	const closed = items.filter((i) => i.kind === "closed");
	const exactCount = closed.filter((i) => i.exact).length;
	return {
		note:
			"Closed questions are graded automatically: right only when the selected set equals the correct set exactly " +
			"(score 100, otherwise 0; 'partial' is informative). Open questions are NOT graded here — grade each one 1–100 " +
			"yourself against your committed model answers, then conclude once.",
		closed: {
			count: closed.length,
			exact: exactCount,
			percent: closed.length ? Math.round((exactCount / closed.length) * 100) : null,
		},
		open: { count: items.length - closed.length, unanswered: items.filter((i) => i.kind === "open" && !i.answered).map((i) => i.number) },
		unansweredClosed: closed.filter((i) => !i.answered).map((i) => i.number),
		items,
	};
}

const practiceInstructions = [
	"EXAM SHEET. In an exam simulation, pose the whole exam as ONE `exam_sheet` problem instead of one problem per question — the learner answers everything in one go and submits once.",
	"Counts: use exactly the numbers in his opening (e.g. \"10 closed + 5 open\"); if he gives none, 10 closed + 5 open. When he attached material, call `exam_plan` FIRST with those counts and write item k from slot k (same kind, only that slot's excerpt, its trap patterns, same order); without files, spread the questions over the whole topic yourself. Always follow the question-style rules of the exam simulation (multiple right answers without saying how many, options differing by one detail, size calculations, invented-algorithm distractors, write-the-formulas problems, yes/no with justification).",
	"Pose: statement = one line naming the exam, the counts, \"no hints; results after you submit\". mode = composition. payload.items in answer order: closed items with prompt, topic, options keyed A, B, C… (2–8) and correct = EVERY right key (one or more; vary how many across items — sometimes one, sometimes several, sometimes all but one); open items with prompt and topic only. The learner always sees checkboxes and is never told how many are right — never write \"select one\" or \"select all that apply\" in a closed prompt. modelSolution = the full answer key in Markdown, committed now: for every item its number, the right keys (closed) or the model answer (open), and one line naming the trap.",
	"While the sheet is open give no hints and answer no content questions — only clarify wording.",
	"After the submission arrives: the processing result already grades every closed item (exact set = right). Do NOT re-grade closed items. Grade every open item 1–100 with the doctrine's bands against your model answer (blank = 1). If the sheet came from `exam_plan`, call `exam_record_scores` with the planId and every item's score (closed 100 if exact, else 0). Then call `conclude` ONCE: score = the rounded average over ALL items (closed: 100 if exact, else 0; open: your score); outcome = solved if score ≥ 60, otherwise surrendered; rung null; retest false; verdict = a Markdown table with columns #, Topic, Type, Score (one row per item), then one line on the weakest area. In the same reply, after conclude: the mark out of 30 (score × 30 / 100, rounded — an estimate, not the professor's grading), then for each wrong or weak item one line on what went wrong and where to review it, then one line of coverage (sections of his material asked so far, and the ones never asked yet). A second submission of the same sheet is not part of the simulation: if one arrives before you concluded, grade only the first.",
].join(" ");

function activate(ctx) {
	const unregisterProblem = ctx.registerProblemType({
		id: TYPE_ID,
		label: "Exam sheet",
		contractVersion: CONTRACT_VERSION,
		tool: {
			toolName: TOOL_NAME,
			description:
				"Pose a WHOLE mock exam as one practice problem: payload.items lists every closed question (options A–H, " +
				"correct = every right key, one or more) and open question (prompt only), in answer order. The learner sees " +
				"checkboxes and text fields, answers everything and submits once. Closed items are graded automatically on " +
				"submission; grade the open ones yourself, then conclude once. Commit the full answer key in modelSolution.",
		},
		problemSchema,
		submissionSchema,
		validateProblem(context) {
			const problems = problemProblems(context.input.payload);
			return problems.length ? problems : undefined;
		},
		validateSubmission(context) {
			const problems = submissionProblems(context.input.payload, context.submission);
			return problems.length ? problems : undefined;
		},
		processSubmission(context) {
			context.signal.throwIfAborted();
			return gradeSheet(context.input.payload, context.submission);
		},
	});
	const unregisterInstructions = ctx.registerInstructions({ agents: ["practice"], text: practiceInstructions });
	return () => {
		unregisterInstructions();
		unregisterProblem();
	};
}

module.exports = {
	activate,
	// Exported for tests.
	TYPE_ID,
	TOOL_NAME,
	problemSchema,
	submissionSchema,
	problemProblems,
	submissionProblems,
	gradeSheet,
	practiceInstructions,
};
