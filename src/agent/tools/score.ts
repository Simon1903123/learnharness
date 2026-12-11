import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { invalidInputResult } from "../tool-execute.ts";
import { SCORE_TOOL, scoreValue } from "../../core/scores.ts";

/**
 * The lesson-side score (Simone's fork): after every free-recall answer
 * (explain / recall) the agent records a 1–100 score with a one-line
 * reason. SERVER-SIDE and instant: the call is the record — the view
 * joins the session context onto it and the transcript renders it as a
 * badge card. NOT terminate: the same reply goes on with the feedback.
 */
export const scoreInputSchema = Type.Object({
	score: Type.Integer({
		minimum: 1,
		maximum: 100,
		description:
			"REQUIRED — the score from 1 to 100 for the free-recall answer that just came back, judged strictly against your committed answer. Bands: 90–100 complete and precise; 70–89 correct in substance, one step or detail missing or vague; 40–69 partial (right core, important gaps, or right and wrong mixed); 1–39 wrong, mostly empty, or built on a wrong model. An honest \"I don't know\" scores 1.",
	}),
	reason: Type.String({
		description:
			"REQUIRED — one short line: what earned the points and what cost them. In the learner's language.",
	}),
});

/** Models sometimes send the number as a string ("72") or a float
 *  (72.0): coerce before validation; anything else passes through and
 *  validation reports it honestly. */
function prepareScoreArguments(args: unknown): unknown {
	if (!args || typeof args !== "object" || Array.isArray(args)) return args;
	const o = args as { score?: unknown };
	if (typeof o.score === "string" && /^\s*\d+(\.0+)?\s*$/.test(o.score)) return { ...o, score: Number(o.score) };
	return o;
}

export const scoreTool: AgentTool<typeof scoreInputSchema> = {
	name: SCORE_TOOL,
	label: SCORE_TOOL,
	description:
		"Record the 1–100 score of the learner's free-recall answer (explain / recall). Call it ONCE, right after his " +
		"answer comes back and BEFORE your feedback; the learner sees it as a score badge with your reason, his stated " +
		"confidence and the session average. Then give your feedback in prose — do not restate the number. Never " +
		"call it for multiple-choice answers (they are already graded right/wrong) or for anything but a free-recall answer.",
	parameters: scoreInputSchema,
	prepareArguments: prepareScoreArguments as AgentTool<typeof scoreInputSchema>["prepareArguments"],
	executionMode: "sequential",
	execute: async (_toolCallId, input) => {
		const problems: string[] = [];
		if (scoreValue(input.score) === undefined) problems.push("score must be an integer from 1 to 100.");
		if (typeof input.reason !== "string" || input.reason.trim().length === 0) problems.push("reason must be a short non-empty line.");
		if (problems.length > 0) return invalidInputResult(SCORE_TOOL, problems);
		return {
			content: [
				{
					type: "text",
					text: `Score ${input.score}/100 recorded — the learner sees the badge. Continue with your feedback; do not restate the number.`,
				},
			],
			details: { score: input.score, reason: input.reason.trim() },
		};
	},
};
