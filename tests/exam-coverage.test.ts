/**
 * Material coverage (Simone's fork): sections from the whole extracted
 * text, the random coverage-weighted exam plan, the score history, the
 * professor's trap patterns, and the agent tools over a real file.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {
	coverageSummary,
	emptyCoverage,
	excerptOf,
	parseExtractedPages,
	parseHeading,
	planExam,
	readCoverage,
	recordScores,
	repairLigatures,
	sectionWeight,
	seededRandom,
	splitSections,
	studySections,
	type CoverageState,
	type ExamCoverageStore,
	type Material,
} from "../src/core/exam-coverage.ts";
import { styleHintsFor } from "../src/core/exam-style.ts";
import { examPlanTool, examRecordScoresTool, materialOutlineTool, materialSectionTool } from "../src/agent/tools/material.ts";

const para = (topic: string, n = 6) => Array.from({ length: n }, (_, i) => `${topic} sentence ${i + 1} explains one more detail of the ${topic} mechanism in plain words.`).join(" ");

/** A synthetic chapter in pdfExtract's format. */
function chapter(): string {
	return [
		"--- Page 1 ---",
		"# Chapter 1",
		"# Introduction to security",
		"## 1.1 Why security matters",
		para("motivation", 8),
		"### 1.1.1 Complexity of systems",
		para("complexity", 8),
		"--- Page 2 ---",
		"1.2. WHAT IS SECURITY? 12",
		"## 1.2 Security properties",
		"Short lead-in.",
		"### 1.2.1 Confidentiality",
		para("confidentiality", 8),
		"### 1.2.2 Integrity and availability",
		para("integrity", 8),
		"--- Page 3 ---",
		"### 1.3.1 Threat model: where is the enemy? Which actions can",
		"### it perform?",
		para("threat model", 8),
		"10 million attacks per month are counted by vendors.",
		"### 1.3.2 Packet sning and IP spoong",
		para("sniffing", 3),
		"### 1.3.3 Trac analysis",
		para("traffic", 3),
		"--- Page 4 ---",
		"## 1.4 Virus & Co. (malware)",
		para("malware worm virus trojan", 10),
		"## 1.5 A prova di coglione",
		para("riassunto", 12),
		"### 1.5.1 Le coppie che si confondono",
		para("coppie", 12),
	].join("\n");
}

const material = (): Material => ({ key: "m1", label: "cap1.pdf", sections: splitSections(parseExtractedPages(chapter())) });

describe("text repair and headings", () => {
	it("restores words that lost their ligatures, never short ones", () => {
		assert.equal(repairLigatures("Packet sning and IP spoong hit the rewall"), "Packet sniffing and IP spoofing hit the firewall");
		assert.equal(repairLigatures("Condentiality is dicile"), "Confidentiality is difficile");
		assert.equal(repairLigatures("le x ne"), "le x ne", "stripped forms under 4 letters are real words elsewhere");
	});

	it("recognizes numbered headings and rejects prose and running headers", () => {
		assert.deepEqual(parseHeading("## 1.10.5 Denial-of-Service (DoS)"), { number: "1.10.5", title: "Denial-of-Service (DoS)", hashes: 2 });
		assert.ok(parseHeading("1.4 Analysis and management"));
		assert.equal(parseHeading("10 million attacks per month"), null);
		assert.equal(parseHeading("1. Find the assets"), null);
		assert.equal(parseHeading("1.2. WHAT IS SECURITY? 12"), null);
	});
});

describe("sections", () => {
	const m = material();

	it("splits at numbered headings, joins wrapped titles, marks recaps", () => {
		const keys = m.sections.map((s) => s.key);
		assert.ok(keys.some((k) => k.split("+")[0] === "1.1"), keys.join(" "));
		assert.ok(keys.some((k) => k.startsWith("1.3.1")));
		const threat = m.sections.find((s) => s.key.startsWith("1.3.1"))!;
		assert.match(threat.title, /Which actions can it perform\?/);
		assert.ok(threat.text.includes("10 million attacks"), "prose numbers stay text");
		assert.ok(m.sections.filter((s) => s.key.includes("1.5")).every((s) => s.summary));
		assert.ok(m.sections.some((s) => s.key.includes("1.5.1")));
		assert.ok(!m.sections.some((s) => /WHAT IS SECURITY/.test(s.text)), "running headers are dropped");
	});

	it("merges a tiny lead-in forward and clusters small siblings", () => {
		const conf = m.sections.find((s) => s.key.includes("1.2.1"))!;
		assert.match(conf.title, /Security properties › Confidentiality/);
		const small = m.sections.find((s) => s.key.includes("1.3.2"))!;
		assert.ok(small.key.includes("1.3.3"), `small siblings cluster: ${small.key}`);
		assert.match(small.text, /sniffing/, "ligatures repaired at parse time");
	});

	it("study sections drop recaps when the full text is there, keep them when they are all there is", () => {
		assert.ok(studySections(m.sections).every((s) => !s.summary));
		const recapsOnly = m.sections.filter((s) => s.summary);
		assert.equal(studySections(recapsOnly).length, recapsOnly.length);
	});

	it("chunks by pages when there are no numbered headings", () => {
		const pages = parseExtractedPages(["--- Page 1 ---", para("a", 30), "--- Page 2 ---", para("b", 30), "--- Page 3 ---", para("c", 30)].join("\n"));
		const chunks = splitSections(pages, { chunkChars: 2500 });
		assert.ok(chunks.length >= 2);
		assert.ok(chunks.every((c) => /^p\d+-\d+$/.test(c.key)));
	});

	it("skips table-of-contents pages entirely", () => {
		const toc = Array.from({ length: 8 }, (_, i) => `1.${i + 1} Topic number ${i + 1} . . . . . . . . . . . . ${i + 3}`).join("\n");
		const sections = splitSections(parseExtractedPages(`--- Page 0 ---\nContents\n${toc}\n${chapter()}`));
		assert.ok(!sections.some((s) => /Topic number|\. \. \./.test(s.title + s.text)));
		assert.ok(sections.some((s) => s.key.split("+")[0] === "1.1"));
	});

	it("splits a huge section into parts", () => {
		const pages = parseExtractedPages(["--- Page 1 ---", "## 2.1 First", Array.from({ length: 12 }, () => para("long", 10)).join("\n\n"), "## 2.2 Second", para("x", 6)].join("\n"));
		const parts = splitSections(pages, { maxChars: 3000 }).filter((s) => s.key.startsWith("2.1#"));
		assert.ok(parts.length >= 2);
		assert.match(parts[0]!.title, /\(part 1\)/);
	});
});

describe("the exam plan", () => {
	const m = material();
	const study = studySections(m.sections);

	it("draws breadth first: distinct sections while they last, exact kind counts, deterministic per seed", () => {
		const a = planExam([m], emptyCoverage(), { closed: 2, open: 2, random: seededRandom(7), now: "2026-12-12T10:00:00.000Z" });
		const b = planExam([m], emptyCoverage(), { closed: 2, open: 2, random: seededRandom(7), now: "2026-12-12T10:00:00.000Z" });
		assert.deepEqual(a.slots.map((s) => s.section), b.slots.map((s) => s.section));
		assert.equal(new Set(a.slots.map((s) => s.section)).size, 4);
		assert.equal(a.slots.filter((s) => s.kind === "closed").length, 2);
		assert.deepEqual(a.slots.map((s) => s.slot), [1, 2, 3, 4]);
		assert.ok(a.slots.every((s) => !study.every((x) => x.key !== s.section)), "only study sections");
		assert.ok(a.slots.every((s) => s.excerpt.length > 0));
	});

	it("covers every section before repeating one, and marks the repeats", () => {
		const n = study.length + 2;
		const plan = planExam([m], emptyCoverage(), { closed: n, open: 0, random: seededRandom(3) });
		assert.equal(new Set(plan.slots.map((s) => s.section)).size, study.length);
		assert.equal(plan.slots.filter((s) => s.repeat).length, 2);
	});

	it("counts asks in the history and stores the plan", () => {
		const plan = planExam([m], emptyCoverage(), { closed: 1, open: 1, random: seededRandom(11) });
		for (const s of plan.slots) assert.equal(plan.state.materials.m1!.sections[s.section]!.asked, 1);
		assert.equal(plan.state.plans[plan.planId]!.slots.length, 2);
		const cov = coverageSummary(m, plan.state);
		assert.equal(cov.asked, 2);
		assert.equal(cov.neverAsked.length, study.length - 2);
	});

	it("asked sections are less likely, weak ones more likely", () => {
		assert.ok(sectionWeight(1000, { asked: 3, scores: [] }) < sectionWeight(1000));
		assert.ok(sectionWeight(1000, { asked: 1, scores: [20, 30] }) > sectionWeight(1000, { asked: 1, scores: [95] }));
		assert.ok(sectionWeight(1000, { asked: 3, scores: [] }) > 0, "never excluded");
		// Empirically: one section asked many times is drawn far less often.
		const target = study[0]!.key;
		const state: CoverageState = { version: 1, materials: { m1: { label: "x", sections: { [target]: { asked: 6, scores: [] } } } }, plans: {} };
		let fresh = 0, worn = 0;
		const random = seededRandom(99);
		for (let i = 0; i < 400; i++) {
			if (planExam([m], emptyCoverage(), { closed: 1, open: 0, random }).slots[0]!.section === target) fresh++;
			if (planExam([m], state, { closed: 1, open: 0, random }).slots[0]!.section === target) worn++;
		}
		assert.ok(worn < fresh / 2, `worn ${worn} vs fresh ${fresh}`);
	});

	it("excerpts stay within the cap at paragraph boundaries", () => {
		const text = Array.from({ length: 10 }, (_, i) => `Paragraph ${i} ${"x".repeat(300)}`).join("\n\n");
		const ex = excerptOf(text, 1000, seededRandom(1));
		assert.ok(ex.length <= 1000);
		assert.match(ex, /^Paragraph \d/);
	});
});

describe("score history", () => {
	it("records per-slot scores once, refuses junk, keeps the last five", () => {
		const m = material();
		const plan = planExam([m], emptyCoverage(), { closed: 2, open: 1, random: seededRandom(5) });
		const first = recordScores(plan.state, plan.planId, [{ slot: 1, score: 100 }, { slot: 2, score: 0 }, { slot: 3, score: 45 }, { slot: 9, score: 50 }]);
		assert.equal(first.recorded, 2);
		assert.equal(first.problems.length, 2);
		const again = recordScores(first.state, plan.planId, [{ slot: 1, score: 80 }]);
		assert.equal(again.recorded, 0);
		assert.match(again.problems[0]!, /already recorded/);
		assert.equal(recordScores(first.state, "nope", [{ slot: 1, score: 50 }]).recorded, 0);
		const section = plan.slots[2]!.section;
		assert.deepEqual(first.state.materials.m1!.sections[section]!.scores, [45]);
	});

	it("reads malformed stored state as empty", () => {
		assert.deepEqual(readCoverage(null), emptyCoverage());
		assert.deepEqual(readCoverage({ version: 2 }), emptyCoverage());
	});
});

describe("the professor's trap patterns", () => {
	it("match by title, or by at least two mentions in the text", () => {
		assert.match(styleHintsFor("2.4 Modes of operation: ECB, CBC, CTR", "")[0]!, /parallel/);
		assert.match(styleHintsFor("Virus & Co. (malware)", "")[0]!, /worm/);
		assert.equal(styleHintsFor("Overview", "it mentions RADIUS once").length, 0);
		assert.ok(styleHintsFor("Overview", "RADIUS here and RADIUS there").length > 0);
		assert.ok(styleHintsFor("6.3 IPsec", "").some((h) => /4 SAs and 2 SPs/.test(h)));
	});
});

describe("the material tools over a real file", () => {
	it("outline, section, plan and record work end to end", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lh-material-"));
		const file = path.join(dir, "cap1.pdf");
		await fs.writeFile(file, "%PDF-fake bytes for hashing");
		let stored: CoverageState = emptyCoverage();
		const coverageStore: ExamCoverageStore = { read: () => stored, write: (s) => { stored = s; } };
		const ctx = { coverageStore, extract: async () => chapter() };
		const text = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? "").join("");

		const outline = text(await materialOutlineTool(ctx).execute("t1", { paths: [file] }) as never);
		assert.match(outline, /cap1\.pdf/);
		assert.match(outline, /recap/);
		assert.match(outline, /\[1\.4\] 1\.4 Virus & Co\. \(malware\)/);

		const section = text(await materialSectionTool(ctx).execute("t2", { path: file, section: "malware" }) as never);
		assert.match(section, /malware worm virus trojan sentence 1/);

		const planText = text(await examPlanTool(ctx).execute("t3", { paths: [file], closed: 2, open: 1 }) as never);
		const planId = /planId: (\S+)/.exec(planText)![1]!;
		assert.equal((planText.match(/### Slot \d/g) ?? []).length, 3);
		assert.match(planText, /Excerpt:\n<<</);
		assert.ok(Object.keys(stored.plans).includes(planId));

		const recorded = text(await examRecordScoresTool(ctx).execute("t4", { planId, scores: [{ slot: 1, score: 100 }, { slot: 2, score: 30 }, { slot: 3, score: 70 }] }) as never);
		assert.match(recorded, /Recorded 3 score/);
		await fs.rm(dir, { recursive: true, force: true });
	});

	it("refuses unsupported files and empty counts", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lh-material-"));
		const file = path.join(dir, "slides.pptx");
		await fs.writeFile(file, "x");
		await assert.rejects(materialOutlineTool({}).execute("t5", { paths: [file] }) as Promise<unknown>, /Unsupported material type/);
		const md = path.join(dir, "notes.md");
		await fs.writeFile(md, chapter().replace(/--- Page \d+ ---\n/g, ""));
		await assert.rejects(examPlanTool({}).execute("t6", { paths: [md], closed: 0, open: 0 }) as Promise<unknown>, /at least 1/);
		await fs.rm(dir, { recursive: true, force: true });
	});
});
