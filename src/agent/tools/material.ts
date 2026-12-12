/**
 * Material tools (Simone's fork): read the learner's PDFs WHOLE.
 *
 *   material_outline   every section of one or more PDFs (teacher, prober, practice)
 *   material_section   the verbatim text of one section            (teacher, prober, practice)
 *   exam_plan          random, coverage-weighted question slots     (practice)
 *   exam_record_scores per-slot scores into the coverage history    (practice)
 *
 * The pdf job answers ONE question with a brief; these tools give the
 * agent the full section map and the exact text, so lessons and exams can
 * cover all of the material instead of whatever a brief stressed.
 * File access follows the same policy as read/ls; the coverage history
 * arrives through the ExamCoverageStore port (absent = no memory).
 */

import * as fs from "node:fs/promises";
import { createHash } from "node:crypto";
import * as path from "node:path";
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { serverExecute } from "../tool-execute.ts";
import { resolveSourcePath } from "./fs-shared.ts";
import { resolvePolicy } from "./file-access.ts";
import { pdfExtract } from "../subagents/pdf-ops.ts";
import {
	coverageSummary,
	emptyCoverage,
	parseExtractedPages,
	planExam,
	recordScores,
	repairLigatures,
	splitSections,
	studySections,
	type ExamCoverageStore,
	type Material,
	type MaterialSection,
} from "../../core/exam-coverage.ts";
import { styleHintsFor } from "../../core/exam-style.ts";

export interface MaterialToolContext {
	/** The coverage history (data-dir JSON in production). Absent: plans
	 *  still draw at random, but nothing is remembered between sessions. */
	coverageStore?: ExamCoverageStore;
	/** Test seam: replaces PDF extraction (`--- Page N ---` text). */
	extract?: (file: string) => Promise<string>;
}

const MAX_MATERIALS = 8;
const SECTION_CAP = 12000;

interface Cached { stamp: string; material: Material }
const cache = new Map<string, Cached>();

/** Load one file as a Material: resolved under the file-access policy,
 *  hashed by content, extracted once per (path, mtime, size). */
export async function loadMaterial(p: string, ctx: MaterialToolContext = {}): Promise<Material> {
	const file = resolveSourcePath(p.trim(), resolvePolicy());
	let stat;
	try { stat = await fs.stat(file); } catch { throw new Error(`File not found: ${file}`); }
	if (!stat.isFile()) throw new Error(`Not a file: ${file}`);
	const stamp = `${stat.mtimeMs}:${stat.size}`;
	const hit = cache.get(file);
	if (hit && hit.stamp === stamp && !ctx.extract) return hit.material;
	const bytes = await fs.readFile(file);
	const key = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
	const ext = path.extname(file).toLowerCase();
	let extracted: string;
	if (ctx.extract) extracted = await ctx.extract(file);
	else if (ext === ".pdf") extracted = await pdfExtract(file, "all");
	else if ([".md", ".markdown", ".txt", ".text"].includes(ext)) extracted = `--- Page 1 ---\n${bytes.toString("utf8")}`;
	else throw new Error(`Unsupported material type "${ext || "none"}": use a PDF, .md or .txt file.`);
	const pages = parseExtractedPages(extracted);
	if (!pages.some((pg) => pg.text.trim())) throw new Error(`No readable text in ${path.basename(file)} (a scanned PDF?). Use the pdf tool for image-only pages.`);
	const material: Material = { key, label: path.basename(file), sections: splitSections(pages) };
	cache.set(file, { stamp, material });
	if (cache.size > 16) cache.delete(cache.keys().next().value!);
	return material;
}

function sectionLine(s: MaterialSection): string {
	const pages = s.firstPage === s.lastPage ? `p. ${s.firstPage}` : `pp. ${s.firstPage}–${s.lastPage}`;
	const label = s.number ? `${s.number} ${s.title}` : s.title;
	return `- [${s.key}] ${label} (${pages}, ${s.text.length} chars)${s.summary ? " — recap" : ""}`;
}

function findSection(material: Material, query: string): MaterialSection | undefined {
	const q = query.trim().toLowerCase();
	return (
		material.sections.find((s) => s.key.toLowerCase() === q) ??
		material.sections.find((s) => s.key.split("+").some((k) => k.toLowerCase() === q || k.split("#")[0] === q)) ??
		material.sections.find((s) => s.number?.toLowerCase() === q) ??
		material.sections.find((s) => s.title.toLowerCase().includes(q))
	);
}

const pathsSchema = Type.Array(Type.String({ description: "A PDF (or .md/.txt) path the learner gave or attached." }), { minItems: 1, maxItems: MAX_MATERIALS });

export const materialOutlineInput = Type.Object({ paths: pathsSchema });
export const materialSectionInput = Type.Object({
	path: Type.String({ description: "The PDF path." }),
	section: Type.String({ description: "A section key from material_outline (e.g. \"1.10.5\" or \"1.3.2+1.3.3\"), or a section number or title words." }),
});
export const examPlanInput = Type.Object({
	paths: pathsSchema,
	closed: Type.Integer({ minimum: 0, maximum: 40, description: "Number of closed questions." }),
	open: Type.Integer({ minimum: 0, maximum: 40, description: "Number of open questions." }),
});
export const examRecordInput = Type.Object({
	planId: Type.String({ description: "The planId exam_plan returned." }),
	scores: Type.Array(
		Type.Object({
			slot: Type.Integer({ minimum: 1, description: "Slot number from the plan." }),
			score: Type.Integer({ minimum: 1, maximum: 100, description: "That item's score: closed 100 if exact else 0; open your 1–100 grade." }),
		}),
		{ minItems: 1, maxItems: 80 },
	),
});

export function materialOutlineTool(ctx: MaterialToolContext = {}): AgentTool<typeof materialOutlineInput> {
	return {
		name: "material_outline",
		label: "material_outline",
		description:
			"Read the learner's PDFs WHOLE and list every section (key, title, pages, length; recaps marked). Use it whenever he " +
			"gives you material to study or be tested on — it is the full map, unlike a pdf brief. Then read any section verbatim " +
			"with material_section.",
		parameters: materialOutlineInput,
		executionMode: "sequential",
		execute: serverExecute("material_outline", materialOutlineInput, async (input) => {
			const state = ctx.coverageStore?.read() ?? emptyCoverage();
			const blocks: string[] = [];
			for (const p of input.paths) {
				const m = await loadMaterial(p, ctx);
				const study = studySections(m.sections);
				const cov = coverageSummary(m, state);
				blocks.push(
					[
						`## ${m.label} — ${m.sections.length} sections (${study.length} to study${study.length < m.sections.length ? "; recaps excluded because the full text is present" : ""})`,
						...m.sections.map(sectionLine),
						ctx.coverageStore ? `Coverage so far: ${cov.asked}/${cov.sections} study sections asked in earlier exams.` : "",
					].filter(Boolean).join("\n"),
				);
			}
			return blocks.join("\n\n");
		}),
	};
}

export function materialSectionTool(ctx: MaterialToolContext = {}): AgentTool<typeof materialSectionInput> {
	return {
		name: "material_section",
		label: "material_section",
		description: "The verbatim text of one section of a learner's PDF (key/number/title from material_outline). Teach and check from this text, not from memory.",
		parameters: materialSectionInput,
		executionMode: "sequential",
		execute: serverExecute("material_section", materialSectionInput, async (input) => {
			const m = await loadMaterial(input.path, ctx);
			const s = findSection(m, input.section);
			if (!s) throw new Error(`No section "${input.section}" in ${m.label}. Call material_outline for the keys.`);
			const text = s.text.length > SECTION_CAP ? `${s.text.slice(0, SECTION_CAP)}\n\n[… truncated at ${SECTION_CAP} chars — ask for the next part by its key]` : s.text;
			return `${sectionLine(s)}\n\n${text}`;
		}),
	};
}

export function examPlanTool(ctx: MaterialToolContext = {}): AgentTool<typeof examPlanInput> {
	return {
		name: "exam_plan",
		label: "exam_plan",
		description:
			"Draw an exam over the learner's WHOLE material: reads every PDF, splits it into sections and returns closed+open question " +
			"slots in random order, spread over all sections (sections asked in earlier exams are less likely, weak ones more likely). " +
			"Each slot gives its kind, the verbatim excerpt to write that question from, and the professor's trap patterns that fit. " +
			"Write question k from slot k only. Afterwards record per-slot scores with exam_record_scores.",
		parameters: examPlanInput,
		executionMode: "sequential",
		execute: serverExecute("exam_plan", examPlanInput, async (input) => {
			if (input.closed + input.open < 1) throw new Error("closed + open must be at least 1.");
			if (input.closed + input.open > 40) throw new Error("closed + open must be at most 40.");
			const materials: Material[] = [];
			for (const p of input.paths) materials.push(await loadMaterial(p, ctx));
			const state = ctx.coverageStore?.read() ?? emptyCoverage();
			const plan = planExam(materials, state, { closed: input.closed, open: input.open });
			if (plan.slots.length === 0) throw new Error("The material has no readable sections.");
			ctx.coverageStore?.write(plan.state);
			const lines = [
				`planId: ${plan.planId}`,
				`${plan.slots.length} slots drawn from ${plan.sectionCount} sections of ${materials.map((m) => m.label).join(", ")}.`,
				"Write question k from slot k: its kind, its excerpt only, its trap patterns. Keep the slot order as the answer order.",
				"Never add, drop, reorder or re-topic a slot. Do not show section names or numbers to the learner.",
				"",
			];
			for (const s of plan.slots) {
				const pages = s.firstPage === s.lastPage ? `p. ${s.firstPage}` : `pp. ${s.firstPage}–${s.lastPage}`;
				const hints = styleHintsFor(s.title, s.excerpt);
				lines.push(
					`### Slot ${s.slot} — ${s.kind.toUpperCase()} — ${s.title} (${materials.length > 1 ? `${s.materialLabel}, ` : ""}${pages})${s.repeat ? " — second visit: ask about a DIFFERENT point than the other slot on this section" : ""}`,
					...(hints.length ? ["Trap patterns:", ...hints.map((h) => `- ${h}`)] : []),
					"Excerpt:",
					"<<<",
					repairLigatures(s.excerpt),
					">>>",
					"",
				);
			}
			return lines.join("\n");
		}),
	};
}

export function examRecordScoresTool(ctx: MaterialToolContext = {}): AgentTool<typeof examRecordInput> {
	return {
		name: "exam_record_scores",
		label: "exam_record_scores",
		description:
			"Record the score of every slot of an exam_plan exam (closed: 100 if exact, else 0; open: your 1–100 grade) so later exams " +
			"weigh weak sections up. Call once, after grading and before conclude.",
		parameters: examRecordInput,
		executionMode: "sequential",
		execute: serverExecute("exam_record_scores", examRecordInput, async (input) => {
			if (!ctx.coverageStore) return "Scores noted (no coverage history in this setup).";
			const state = ctx.coverageStore.read();
			const result = recordScores(state, input.planId, input.scores);
			if (result.recorded === 0 && result.problems.length) throw new Error(result.problems.join(" "));
			ctx.coverageStore.write(result.state);
			const plan = result.state.plans[input.planId]!;
			const materialKeys = [...new Set(plan.slots.map((s) => s.material))];
			const coverage = materialKeys.map((k) => {
				const m = result.state.materials[k];
				const sections = Object.values(m?.sections ?? {});
				return `${m?.label ?? k}: ${sections.filter((s) => s.asked > 0).length} sections asked so far`;
			});
			return [
				`Recorded ${result.recorded} score(s).`,
				...result.problems.map((p) => `Skipped: ${p}`),
				...coverage,
			].join("\n");
		}),
	};
}

/** The read-only pair every teaching agent gets. */
export function materialReadTools(ctx: MaterialToolContext = {}): Record<string, AgentTool<any>> {
	return { material_outline: materialOutlineTool(ctx), material_section: materialSectionTool(ctx) };
}

/** The practice set: the read pair plus the exam planner and recorder. */
export function materialPracticeTools(ctx: MaterialToolContext = {}): Record<string, AgentTool<any>> {
	return { ...materialReadTools(ctx), exam_plan: examPlanTool(ctx), exam_record_scores: examRecordScoresTool(ctx) };
}
