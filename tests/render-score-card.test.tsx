/**
 * The 1–100 score badges (Simone's fork) — SSR render pins: the lesson
 * score card, the practice conclusion's score row, and the view join
 * that feeds them.
 */
import React from "react";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderWithInteractionLayers as renderToStaticMarkup } from "./interaction-layer-render.tsx";
import { ScoreCard } from "../components/score-card.tsx";
import { ConcludeCard } from "../components/practice-cards.tsx";
import { projectView } from "../src/core/view.ts";
import type { ArtifactPartProps } from "../src/core";
import type { LhMessage } from "../src/core/native-messages.ts";

const part = (over: Partial<ArtifactPartProps["part"]>): ArtifactPartProps["part"] => ({
	type: "tool-score",
	state: "output-available",
	toolCallId: "call_s1",
	...over,
});

describe("ScoreCard", () => {
	it("renders the badge, the reason, the stated confidence and the session average", () => {
		const html = renderToStaticMarkup(
			<ScoreCard part={part({ input: { score: 72, reason: "Right idea, missed the nonce" }, scoreContext: { confidence: 60, average: 65, count: 3 } })} />,
		);
		assert.match(html, /data-testid="score-card"/);
		assert.match(html, /Score/);
		assert.match(html, /72\/100/);
		assert.match(html, /Right idea, missed the nonce/);
		assert.match(html, /confidence 60%/);
		assert.match(html, /session average 65\/100 · 3 scores/);
		assert.doesNotMatch(html, /confident but wrong|knew more/, "calibrated: no note");
	});

	it("names a confident miss and an unsure hit", () => {
		const over = renderToStaticMarkup(<ScoreCard part={part({ input: { score: 25, reason: "r" }, scoreContext: { confidence: 90, average: 25, count: 1 } })} />);
		assert.match(over, /confident but wrong/);
		const under = renderToStaticMarkup(<ScoreCard part={part({ input: { score: 85, reason: "r" }, scoreContext: { confidence: 20, average: 85, count: 1 } })} />);
		assert.match(under, /knew more than you thought/);
		const one = renderToStaticMarkup(<ScoreCard part={part({ input: { score: 85, reason: "r" }, scoreContext: { average: 85, count: 1 } })} />);
		assert.match(one, /1 score\b/);
		assert.doesNotMatch(one, /confidence \d/, "no stated confidence, no readout");
	});

	it("renders nothing for a refused or still-incomplete call", () => {
		assert.equal(renderToStaticMarkup(<ScoreCard part={part({ input: { score: 72, reason: "r" }, state: "output-error" })} />), "");
		assert.equal(renderToStaticMarkup(<ScoreCard part={part({ input: { reason: "r" }, state: "input-streaming" })} />), "");
		assert.equal(renderToStaticMarkup(<ScoreCard part={part({ input: { score: 140, reason: "r" } })} />), "");
	});
});

describe("ConcludeCard score row", () => {
	it("shows the score beside the outcome when the conclusion scored", () => {
		const html = renderToStaticMarkup(
			<ConcludeCard part={part({ type: "tool-conclude", input: { outcome: "solved", verdict: "Clean.", score: 92 }, reveal: "S.", scoreContext: { average: 80, count: 2 } })} />,
		);
		assert.match(html, /92\/100/);
		assert.match(html, /session average 80\/100 · 2 scores/);
		assert.ok(html.indexOf("92/100") < html.indexOf("Clean."), "score above the verdict");
	});

	it("old conclusions without a score render as before", () => {
		const html = renderToStaticMarkup(<ConcludeCard part={part({ type: "tool-conclude", input: { outcome: "solved", verdict: "Clean." }, reveal: "S." })} />);
		assert.doesNotMatch(html, /score-row|\/100/);
	});
});

describe("the view joins the score context", () => {
	it("folds confidence and the running average onto score parts", () => {
		const messages = [
			{ id: "m1", role: "assistant", content: [{ type: "toolCall", id: "q1", name: "explain", arguments: { question: "Why?", correctAnswer: "Because.", nodeId: "n", type: "check" } }], timestamp: 0, stopReason: "toolUse" },
			{ id: "m2", role: "toolResult", toolCallId: "q1", toolName: "explain", content: [{ type: "text", text: "{}" }], details: { kind: "explain", questionText: "Why?", text: "So.", confidence: 90, answers: [], dontKnow: false }, isError: false, timestamp: 0 },
			{ id: "m3", role: "assistant", content: [{ type: "toolCall", id: "s1", name: "score", arguments: { score: 35, reason: "Wrong model" } }], timestamp: 0, stopReason: "toolUse" },
			{ id: "m4", role: "toolResult", toolCallId: "s1", toolName: "score", content: [{ type: "text", text: "ok" }], details: { score: 35, reason: "Wrong model" }, isError: false, timestamp: 0 },
		] as unknown as LhMessage[];
		const view = projectView(messages);
		const scorePart = view.flatMap((m) => m.parts).find((p) => p.type === "tool-score");
		assert.ok(scorePart, "the score call projects as a tool part");
		assert.deepEqual(scorePart!.scoreContext, { confidence: 90, average: 35, count: 1 });
	});
});
