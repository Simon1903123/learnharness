/**
 * scores — the 1–100 score for open answers (Simone's fork).
 *
 * Two sources, one scale:
 *   - lessons: the `score` tool, called by the agent right after a
 *     free-recall answer (explain / recall) comes back;
 *   - practice: the optional `score` field of a `conclude` call.
 *
 * Pure record folds, no UI: the view joins `scoreContextFor` onto each
 * score / conclude part so the cards render the badge, the learner's
 * stated confidence on the scored answer, and the session's running
 * average without walking the transcript themselves.
 */

import type { LhMessage } from "./native-messages.ts";

/** The lesson-side score tool's model-facing name. */
export const SCORE_TOOL = "score";

/** The free-recall question tools whose answers a score grades. */
const FREE_RECALL_TOOLS: readonly string[] = ["explain", "recall"];

/** The practice conclusion tool (mirrors native-messages' constant). */
const CONCLUDE_TOOL = "conclude";

/** A valid score: an integer from 1 to 100. Anything else is no score. */
export function scoreValue(value: unknown): number | undefined {
	if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
	return value >= 1 && value <= 100 ? value : undefined;
}

/** The score band (the doctrine's four bands): drives the badge color. */
export type ScoreBand = "full" | "good" | "partial" | "wrong";

export function scoreBand(score: number): ScoreBand {
	if (score >= 90) return "full";
	if (score >= 70) return "good";
	if (score >= 40) return "partial";
	return "wrong";
}

/**
 * The calibration read: stated confidence against the score. Only the
 * two informative mismatches are named — sure but wrong (the dangerous
 * one at an exam) and unsure but right (knows more than he thinks).
 */
export type Calibration = "overconfident" | "underconfident" | "calibrated";

export function calibrationOf(confidence: number, score: number): Calibration {
	if (confidence >= 70 && score < 50) return "overconfident";
	if (confidence <= 30 && score >= 70) return "underconfident";
	return "calibrated";
}

/** What the cards need beside the call's own input. */
export interface ScoreContext {
	/** The learner's stated confidence on the scored free-recall answer
	 *  (lessons only; absent when he gave none or said he didn't know). */
	confidence?: number;
	/** The running average of every valid score in the session up to and
	 *  including this one, rounded to an integer. */
	average: number;
	/** How many scores that average covers. */
	count: number;
}

interface ToolCallBlock {
	type: "toolCall";
	id: string;
	name: string;
	arguments?: unknown;
}

function toolCalls(message: LhMessage): ToolCallBlock[] {
	const m = message as { role?: string; content?: unknown };
	if (m.role !== "assistant" || !Array.isArray(m.content)) return [];
	return m.content.filter(
		(b): b is ToolCallBlock =>
			typeof b === "object" && b !== null && (b as { type?: unknown }).type === "toolCall" &&
			typeof (b as { id?: unknown }).id === "string" && typeof (b as { name?: unknown }).name === "string",
	);
}

/** Tool call ids whose result came back as an error (refused input). */
function erroredCallIds(messages: readonly LhMessage[]): Set<string> {
	const out = new Set<string>();
	for (const m of messages) {
		const r = m as { role?: string; isError?: unknown; toolCallId?: unknown };
		if (r.role === "toolResult" && r.isError === true && typeof r.toolCallId === "string") out.add(r.toolCallId);
	}
	return out;
}

/** The score a call carries, if it is a valid scoring call. */
function callScore(block: ToolCallBlock): number | undefined {
	const args = block.arguments as { score?: unknown; outcome?: unknown } | undefined;
	if (block.name === SCORE_TOOL) return scoreValue(args?.score);
	if (block.name === CONCLUDE_TOOL && args?.outcome !== "dismissed") return scoreValue(args?.score);
	return undefined;
}

export interface SessionScore {
	callId: string;
	score: number;
	source: "answer" | "problem";
}

/** Every valid score in the session, in transcript order. */
export function sessionScores(messages: readonly LhMessage[]): SessionScore[] {
	const errored = erroredCallIds(messages);
	const out: SessionScore[] = [];
	for (const m of messages) {
		for (const block of toolCalls(m)) {
			if (errored.has(block.id)) continue;
			const score = callScore(block);
			if (score === undefined) continue;
			out.push({ callId: block.id, score, source: block.name === SCORE_TOOL ? "answer" : "problem" });
		}
	}
	return out;
}

/** The stated confidence on the latest free-recall answer before the
 *  message at `beforeIndex` (exclusive). */
function confidenceBefore(messages: readonly LhMessage[], beforeIndex: number): number | undefined {
	for (let i = beforeIndex - 1; i >= 0; i--) {
		const r = messages[i] as { role?: string; toolName?: unknown; details?: unknown; isError?: unknown };
		if (r.role !== "toolResult" || r.isError === true) continue;
		if (typeof r.toolName !== "string" || !FREE_RECALL_TOOLS.includes(r.toolName)) continue;
		const answer = r.details as { confidence?: unknown; dontKnow?: unknown; dismissed?: unknown } | null | undefined;
		if (!answer || answer.dismissed === true || answer.dontKnow === true) return undefined;
		const c = answer.confidence;
		return typeof c === "number" && Number.isFinite(c) ? c : undefined;
	}
	return undefined;
}

/**
 * The card context for one score / conclude call: the stated confidence
 * on the answer it grades (score calls only) and the running session
 * average up to it. Undefined when the call carries no valid score.
 */
export function scoreContextFor(messages: readonly LhMessage[], callId: string): ScoreContext | undefined {
	const errored = erroredCallIds(messages);
	if (errored.has(callId)) return undefined;
	let total = 0;
	let count = 0;
	for (let i = 0; i < messages.length; i++) {
		for (const block of toolCalls(messages[i]!)) {
			if (errored.has(block.id)) continue;
			const score = callScore(block);
			if (score === undefined) {
				if (block.id === callId) return undefined;
				continue;
			}
			total += score;
			count += 1;
			if (block.id === callId) {
				const confidence = block.name === SCORE_TOOL ? confidenceBefore(messages, i) : undefined;
				return {
					...(confidence !== undefined ? { confidence } : {}),
					average: Math.round(total / count),
					count,
				};
			}
		}
	}
	return undefined;
}
