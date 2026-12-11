"use client";

import { ToolContentResponse } from "@/components/ai-elements/message";
import { StatusBadge } from "@/components/ui/status-badge";
import { calibrationOf, scoreBand, scoreValue, type ArtifactPartProps, type ScoreBand, type ScoreContext } from "@/src/core";

/**
 * The 1–100 score (Simone's fork): the badge for open answers in lessons
 * (ScoreCard, the `score` tool part) and the badge row the practice
 * conclusion carries (ScoreBadgeRow). The view joins `scoreContext`
 * (stated confidence + running session average) onto the part — the
 * cards render pure.
 */

const BAND_COLOR: Record<ScoreBand, string> = {
	full: "var(--lh-success)",
	good: "var(--lh-success)",
	partial: "var(--lh-warning)",
	wrong: "var(--lh-error)",
};

function readContext(value: unknown): ScoreContext | undefined {
	if (!value || typeof value !== "object") return undefined;
	const c = value as Partial<ScoreContext>;
	if (typeof c.average !== "number" || typeof c.count !== "number") return undefined;
	return {
		average: c.average,
		count: c.count,
		...(typeof c.confidence === "number" ? { confidence: c.confidence } : {}),
	};
}

/** The badge, the calibration note and the session average, on one row. */
export function ScoreBadgeRow({ score, context, label }: { score: number; context?: ScoreContext; label: string }) {
	const calibration = context?.confidence !== undefined ? calibrationOf(context.confidence, score) : "calibrated";
	return (
		<div data-testid="score-row" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
			{label}
			<StatusBadge text={`${score}/100`} color={BAND_COLOR[scoreBand(score)]} />
			{context?.confidence !== undefined && (
				<span data-testid="score-confidence" className="normal-case tracking-normal">
					sicurezza {context.confidence}%
				</span>
			)}
			{calibration === "overconfident" && (
				<StatusBadge text="sicuro ma sbagliato" color="var(--lh-error)" />
			)}
			{calibration === "underconfident" && (
				<StatusBadge text="sapevi più di quanto pensavi" color="var(--lh-warning)" />
			)}
			{context && (
				<span data-testid="score-average" className="ml-auto normal-case tracking-normal text-muted-foreground/70">
					media sessione {context.average}/100 · {context.count} {context.count === 1 ? "voto" : "voti"}
				</span>
			)}
		</div>
	);
}

/** The lesson score card: renders once the call carries a valid score. */
export function ScoreCard({ part }: ArtifactPartProps) {
	const input = (part.input ?? {}) as { score?: unknown; reason?: unknown };
	const score = scoreValue(input.score);
	if (score === undefined || part.state === "output-error") return null;
	const reason = typeof input.reason === "string" ? input.reason.trim() : "";
	const context = readContext(part.scoreContext);
	return (
		<div data-testid="score-card" className="lh-card-enter my-1 rounded-xl border bg-card px-4 py-3">
			<ScoreBadgeRow score={score} context={context} label="Punteggio" />
			{reason.length > 0 && (
				<div className="mt-1 text-sm text-foreground/50">
					<ToolContentResponse>{reason}</ToolContentResponse>
				</div>
			)}
		</div>
	);
}

/** The score row a practice conclusion shows, when its call scored. */
export function concludeScore(part: ArtifactPartProps["part"]): { score: number; context?: ScoreContext } | null {
	const input = (part.input ?? {}) as { score?: unknown; outcome?: unknown };
	if (input.outcome === "dismissed") return null;
	const score = scoreValue(input.score);
	if (score === undefined) return null;
	return { score, context: readContext(part.scoreContext) };
}
