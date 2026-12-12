/**
 * Material coverage (Simone's fork) — pure logic, no IO.
 *
 * The problem it solves: the agents never saw a learner's PDF whole — a
 * background reader answered ONE question about it, and the lessons and
 * exams stayed on whatever that brief happened to stress (in practice, the
 * opening pages). Here the WHOLE extracted text is split into sections, and
 *
 *   - `outline` / `sectionText` give the teacher the full map and the
 *     verbatim text of any section;
 *   - `planExam` draws the exam's question slots AT RANDOM over every
 *     section: breadth first (each section at most once until all are
 *     used), longer sections likelier, sections asked in earlier sessions
 *     LESS likely, sections with low past scores MORE likely, kinds
 *     (closed/open) shuffled, order shuffled — and hands each slot the
 *     verbatim excerpt the question must be written from.
 *
 * History lives behind the ExamCoverageStore port (a JSON file at the data
 * dir in production); everything here is a pure fold over it.
 */

// ─── ligature repair ─────────────────────────────────────────────────────────

/**
 * Some PDFs lose their fi/fl/ff/ffi/ffl ligature glyphs in extraction
 * ("sniffing" → "sning", "firewall" → "rewall"). Words of the course's
 * vocabulary (English and Italian) are restored from their stripped form;
 * stripped forms shorter than 4 letters are never touched, so "file" → "le"
 * or "fix" → "x" can never rewrite a real word.
 */
const LIGATURE_WORDS = [
	// English
	"affect", "affected", "affects", "amplification", "artificial", "benefit", "benefits", "buffer", "certificate", "certificates", "certification",
	"classified", "confidential", "confidentiality", "configuration", "configurations", "configure", "configured", "confirm", "confirmed", "confirmation",
	"conflict", "conflicts", "define", "defined", "defines", "definition", "definitions", "difference", "differences", "different", "differently",
	"difficult", "difficulty", "effect", "effective", "effectively", "effects", "efficiency", "efficient", "effort", "efforts", "field", "fields", "figure",
	"figures", "filter", "filtered", "filtering", "filters", "final", "finally", "financial", "finding", "firewall", "firewalls", "first", "flaw", "flaws",
	"flood", "flooding", "floods", "fixed", "fixes", "identification", "identified", "identifies", "identify", "influence", "infinite", "insufficient",
	"justified", "justify", "misconfiguration", "misconfigurations", "modification", "modifications", "modified", "modifies", "modify", "notification",
	"notified", "notifies", "notify", "offer", "offered", "offers", "office", "official", "offline", "profile", "profit", "reflector", "reflectors",
	"sacrifice", "significant", "significantly", "sniff", "sniffer", "sniffing", "specific", "specifically", "specification", "specifications",
	"specified", "specify", "spoof", "spoofed", "spoofing", "sufficient", "traffic", "verifiable", "verification", "verified", "verifies", "verify",
	"workflow", "overflow", "overflows", "fingerprint", "fingerprints", "profiling", "trafficking", "classification", "simplified", "unified",
	// Italian
	"affidabile", "certificato", "certificati", "certificazione", "configurazione", "configurazioni", "difficile", "difficili", "efficace", "efficaci",
	"filtro", "filtri", "firma", "firmare", "firmato", "firme", "fiducia", "flusso", "flussi", "identificazione", "modifica", "modifiche", "modificare",
	"modificato", "modificati", "specifiche", "specifico", "specifici", "sufficiente", "verifica", "verificare", "verificato", "verificati", "fisico", "fisica",
	"fisici", "fisicamente", "finanziarie", "finanziario", "infiltra", "infiltrano", "falsificare", "falsifica", "falsificazione", "classificazione",
];

function stripLigatures(word: string): string {
	return word.replace(/ffi|ffl|ff|fi|fl/g, "");
}

const LIGATURE_REPAIRS: ReadonlyMap<string, string> = new Map(
	LIGATURE_WORDS.map((w) => [stripLigatures(w), w] as const).filter(([stripped, w]) => stripped !== w && stripped.length >= 4),
);
const LIGATURE_RE = new RegExp(`\\b(${[...LIGATURE_REPAIRS.keys()].sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");

export function repairLigatures(text: string): string {
	return text.replace(LIGATURE_RE, (found) => {
		const fixed = LIGATURE_REPAIRS.get(found.toLowerCase());
		if (!fixed) return found;
		if (found === found.toUpperCase() && found.length > 1) return fixed.toUpperCase();
		return found[0] === found[0]!.toUpperCase() ? fixed[0]!.toUpperCase() + fixed.slice(1) : fixed;
	});
}

// ─── pages and sections ──────────────────────────────────────────────────────

export interface MaterialPage {
	number: number;
	text: string;
}

export interface MaterialSection {
	/** Stable key within one material: the section number, or a page range. */
	key: string;
	/** "1.10.5", or undefined for page chunks / untitled lead-in. */
	number?: string;
	title: string;
	firstPage: number;
	lastPage: number;
	text: string;
	/** A recap of other sections (e.g. "A prova di coglione"). */
	summary: boolean;
}

/** Split `pdfExtract` output (`--- Page N ---` markers) into pages. */
export function parseExtractedPages(extracted: string): MaterialPage[] {
	const pages: MaterialPage[] = [];
	const re = /^--- Page (\d+) ---$/gm;
	const marks: { number: number; start: number; end: number }[] = [];
	for (let m = re.exec(extracted); m; m = re.exec(extracted)) marks.push({ number: Number(m[1]), start: m.index, end: m.index + m[0].length });
	for (let i = 0; i < marks.length; i++) {
		const text = repairLigatures(extracted.slice(marks[i]!.end, i + 1 < marks.length ? marks[i + 1]!.start : extracted.length).trim());
		pages.push({ number: marks[i]!.number, text });
	}
	return pages;
}

const HEADING = /^(#{1,6}\s+)?(?:\*\*)?(\d+(?:\.\d+){0,4})(?:\*\*)?\s+(?:\*\*)?(\S.{0,118}?)(?:\*\*)?\s*$/;
/** Running page headers like "1.4. ANALYSIS AND MANAGEMENT OF SECURITY 20". */
const RUNNING_HEADER = /^(#{1,6}\s+)?\d+(?:\.\d+)*\.\s+[A-Z0-9][A-Z0-9 ,.'’()&/:?!-]+\s+\d+\s*$/;
const SUMMARY_TITLE = /a prova di coglione|\briassunt|\bsummary\b|\brecap\b|cheat ?sheet/i;

function numberParts(n: string): number[] {
	return n.split(".").map(Number);
}
function compareNumbers(a: string, b: string): number {
	const x = numberParts(a), y = numberParts(b);
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const d = (x[i] ?? -1) - (y[i] ?? -1);
		if (d !== 0) return d;
	}
	return 0;
}

interface RawHeading {
	number: string;
	title: string;
	hashes: number;
}

/** A numbered heading line, or null. Plain (non-#) lines need a dotted
 *  number ("1.10", not "10") so prose like "10 million attacks" never
 *  opens a section; titles start with a letter and do not end a sentence. */
export function parseHeading(line: string): RawHeading | null {
	const m = HEADING.exec(line.trim());
	if (!m) return null;
	const hashes = m[1] ? m[1].trim().length : 0;
	const number = m[2]!;
	const title = m[3]!.replace(/\*\*/g, "").trim();
	if (!hashes && !number.includes(".")) return null;
	if (!/^[A-Za-zÀ-ÿ0-9(“"']/.test(title)) return null;
	if (/^\d/.test(title) && !hashes) return null;
	if (!hashes && /[.;:]$/.test(title) && title.split(/\s+/).length > 6) return null;
	if (title.length > 110) return null;
	// A table-of-contents entry: dot leaders, or a trailing page number after spacing dots.
	if (/(?:\.\s?){3,}/.test(title) || /\.{2,}\s*\d+$/.test(title)) return null;
	return { number, title, hashes };
}

export interface SplitOptions {
	/** Sections shorter than this merge into the next one. */
	minChars?: number;
	/** Sections longer than this split into parts at paragraph breaks. */
	maxChars?: number;
	/** Target size of page chunks when the material has no numbered headings. */
	chunkChars?: number;
	/** Small sibling sections are clustered until they reach this size. */
	clusterChars?: number;
}

/**
 * Split pages into sections at numbered headings (strictly increasing
 * numbers — a stray match out of order is ordinary text). Tiny sections
 * merge forward, huge ones split; a heading continued on the next line
 * ("### 1.8.2 Threat model… Which actions can" / "### it perform?") is
 * joined. Without any usable heading, the material is chunked by pages.
 */
export function splitSections(pages: readonly MaterialPage[], options: SplitOptions = {}): MaterialSection[] {
	const minChars = options.minChars ?? 220;
	const maxChars = options.maxChars ?? 7000;
	const chunkChars = options.chunkChars ?? 3500;
	interface Draft { number?: string; title: string; firstPage: number; lastPage: number; lines: string[] }
	const drafts: Draft[] = [];
	let current: Draft | null = null;
	let last: string | null = null;
	let pendingTitleHashes = 0;
	for (const page of pages) {
		const lines = page.text.split("\n");
		// A contents page lists many numbered entries: none of them opens a section…
		// …and its text is not study material either.
		if (isContentsPage(lines)) continue;
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i]!;
			if (RUNNING_HEADER.test(line.trim())) continue;
			const heading = parseHeading(line);
			if (heading && (last === null || compareNumbers(heading.number, last) > 0)) {
				last = heading.number;
				current = { number: heading.number, title: heading.title, firstPage: page.number, lastPage: page.number, lines: [] };
				drafts.push(current);
				pendingTitleHashes = heading.hashes;
				continue;
			}
			// A heading wrapped onto the next line, at the same markdown level.
			if (current && pendingTitleHashes > 0 && current.lines.every((l) => !l.trim())) {
				const cont = /^(#{1,6})\s+(\S.*)$/.exec(line.trim());
				if (cont && cont[1]!.length === pendingTitleHashes && !parseHeading(line)) {
					current.title = `${current.title} ${cont[2]!.trim()}`;
					continue;
				}
			}
			if (line.trim()) pendingTitleHashes = 0;
			if (!current) {
				current = { title: "Opening", firstPage: page.number, lastPage: page.number, lines: [] };
				drafts.push(current);
			}
			current.lines.push(line);
			current.lastPage = page.number;
		}
	}

	const numbered = drafts.filter((d) => d.number !== undefined);
	if (numbered.length < 2) return chunkByPages(pages, chunkChars);

	let sections: MaterialSection[] = drafts.map((d) => ({
		key: d.number ?? `p${d.firstPage}`,
		...(d.number !== undefined ? { number: d.number } : {}),
		title: d.title.replace(/^#+\s*/, "").trim(),
		firstPage: d.firstPage,
		lastPage: d.lastPage,
		text: d.lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
		summary: false,
	}));

	// Recaps: a summary-titled section and everything numbered under it.
	const summaryRoots = sections.filter((s) => s.number && SUMMARY_TITLE.test(s.title)).map((s) => s.number!);
	sections = sections.map((s) => ({
		...s,
		summary: !!s.number && summaryRoots.some((root) => s.number === root || s.number!.startsWith(`${root}.`)),
	}));

	// Merge tiny sections forward (a parent heading right before its first
	// child, a two-line lead-in), keeping the parent's title as context.
	const merged: MaterialSection[] = [];
	let carry: MaterialSection | null = null;
	for (const s of sections) {
		if (carry) {
			s.title = carry.number ? `${carry.title} › ${s.title}` : s.title;
			s.text = carry.text ? `${carry.text}\n\n${s.text}` : s.text;
			s.firstPage = carry.firstPage;
			carry = null;
		}
		if (s.text.length < minChars && s !== sections[sections.length - 1]) { carry = s; continue; }
		merged.push(s);
	}
	if (carry) {
		const prev = merged[merged.length - 1];
		if (prev) { prev.text = `${prev.text}\n\n${carry.title}\n${carry.text}`.trim(); prev.lastPage = carry.lastPage; }
		else merged.push(carry);
	}

	// Cluster small siblings (1.10.2 + 1.10.3 + 1.10.4 …) so every section
	// carries enough text for a real question; recaps never mix with text.
	const clusterChars = options.clusterChars ?? 900;
	const clustered: MaterialSection[] = [];
	for (const s of merged) {
		const prev = clustered[clustered.length - 1];
		const related = !!prev && prev.summary === s.summary && sameParent(prev, s);
		const forward = related && prev!.text.length < clusterChars && (s.text.length < clusterChars * 1.5 || prev!.text.length < 520);
		const backward = related && s.text.length < 520 && prev!.text.length < 2000;
		if (prev && (forward || backward)) {
			prev.key = `${prev.key}+${s.key}`;
			prev.title = `${prev.title} · ${s.number ? `${s.number} ` : ""}${s.title}`;
			prev.text = `${prev.text}\n\n${s.number ? `${s.number} ` : ""}${s.title}\n${s.text}`;
			prev.lastPage = s.lastPage;
			continue;
		}
		clustered.push({ ...s });
	}

	// Split huge sections into parts at paragraph breaks.
	const out: MaterialSection[] = [];
	for (const s of clustered) {
		if (s.text.length <= maxChars) { out.push(s); continue; }
		const parts = splitText(s.text, Math.ceil(s.text.length / Math.ceil(s.text.length / (maxChars * 0.6))));
		parts.forEach((text, i) => out.push({ ...s, key: `${s.key}#${i + 1}`, title: `${s.title} (part ${i + 1})`, text }));
	}
	return out.filter((s) => s.text.length > 0);
}

/** A table-of-contents page: many numbered lines ending in page numbers,
 *  or dot leaders, and little prose. */
function isContentsPage(lines: readonly string[]): boolean {
	const entries = lines.filter((l) => /^\s*(#{1,6}\s+)?\d+(\.\d+)*\s+\S.*?(\s\.){2,}.*\d+\s*$|^\s*(#{1,6}\s+)?\d+(\.\d+)+\s+\S.*\s\d{1,4}\s*$/.test(l)).length;
	const leaders = lines.filter((l) => /(\s?\.){5,}\s*\d+\s*$/.test(l)).length;
	return entries >= 6 || leaders >= 6;
}

/** Siblings: same number prefix minus the last part ("1.10.2" ~ "1.10.5"),
 *  or a parent and its child ("1.11" ~ "1.11.1"). */
function sameParent(a: MaterialSection, b: MaterialSection): boolean {
	const lastOf = (key: string) => key.split("+").pop()!.split("#")[0]!;
	const x = lastOf(a.key), y = lastOf(b.key);
	if (!a.number || !b.number) return false;
	const px = x.split(".").slice(0, -1).join("."), py = y.split(".").slice(0, -1).join(".");
	return (px !== "" && px === py) || y.startsWith(`${x}.`);
}

function splitText(text: string, target: number): string[] {
	const paragraphs = text.split(/\n\s*\n/);
	const parts: string[] = [];
	let buf = "";
	for (const p of paragraphs) {
		if (buf && buf.length + p.length > target) { parts.push(buf.trim()); buf = ""; }
		buf += (buf ? "\n\n" : "") + p;
	}
	if (buf.trim()) parts.push(buf.trim());
	return parts;
}

function chunkByPages(pages: readonly MaterialPage[], chunkChars: number): MaterialSection[] {
	const out: MaterialSection[] = [];
	let group: MaterialPage[] = [];
	let size = 0;
	const flush = () => {
		if (!group.length) return;
		const first = group[0]!.number, last = group[group.length - 1]!.number;
		out.push({ key: `p${first}-${last}`, title: first === last ? `Page ${first}` : `Pages ${first}–${last}`, firstPage: first, lastPage: last, text: group.map((p) => p.text).join("\n\n").trim(), summary: false });
		group = []; size = 0;
	};
	for (const p of pages) {
		if (!p.text.trim()) continue;
		group.push(p); size += p.text.length;
		if (size >= chunkChars) flush();
	}
	flush();
	return out;
}

/**
 * The sections an exam or lesson draws from: recaps are dropped when the
 * full text is also there (they would count every topic twice), and kept
 * when the material IS the recap (a summaries-only PDF).
 */
export function studySections(sections: readonly MaterialSection[]): MaterialSection[] {
	const full = sections.filter((s) => !s.summary);
	const fullChars = full.reduce((n, s) => n + s.text.length, 0);
	const allChars = sections.reduce((n, s) => n + s.text.length, 0);
	return full.length > 0 && fullChars >= allChars * 0.25 ? full : [...sections];
}

// ─── history ─────────────────────────────────────────────────────────────────

export interface SectionHistory {
	asked: number;
	/** Most recent last; at most SCORE_MEMORY kept. */
	scores: number[];
	lastAskedAt?: string;
}

export interface PlanRecord {
	createdAt: string;
	slots: { slot: number; material: string; section: string }[];
	/** Slots already scored (exam_record_scores is idempotent per slot). */
	scored?: number[];
}

export interface CoverageState {
	version: 1;
	materials: Record<string, { label: string; sections: Record<string, SectionHistory> }>;
	plans: Record<string, PlanRecord>;
}

export const SCORE_MEMORY = 5;
const PLAN_MEMORY = 200;

export function emptyCoverage(): CoverageState {
	return { version: 1, materials: {}, plans: {} };
}

/** Defensive read of a stored state: anything malformed becomes empty. */
export function readCoverage(value: unknown): CoverageState {
	if (!value || typeof value !== "object") return emptyCoverage();
	const v = value as Partial<CoverageState>;
	if (v.version !== 1 || !v.materials || typeof v.materials !== "object" || !v.plans || typeof v.plans !== "object") return emptyCoverage();
	return { version: 1, materials: v.materials, plans: v.plans };
}

/** The storage port (the data-dir JSON file in production). */
export interface ExamCoverageStore {
	read(): CoverageState;
	write(state: CoverageState): void;
}

// ─── the exam plan ───────────────────────────────────────────────────────────

export interface Material {
	/** Content hash of the file: the same PDF at another path is the same material. */
	key: string;
	label: string;
	sections: MaterialSection[];
}

export interface ExamSlot {
	slot: number;
	kind: "closed" | "open";
	material: string;
	materialLabel: string;
	section: string;
	title: string;
	firstPage: number;
	lastPage: number;
	excerpt: string;
	/** Second visit of a section in one exam: write about a different point. */
	repeat: boolean;
}

/** Mulberry32: a small seedable PRNG, so tests are deterministic. */
export function seededRandom(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Draw weight of one section. Length counts sub-linearly (a long section
 * covers more, but must not crowd out the rest); every earlier ask divides
 * the weight (asked sections are LESS likely, never excluded); a weak past
 * average multiplies it.
 */
export function sectionWeight(length: number, history?: SectionHistory): number {
	const base = Math.sqrt(Math.max(length, 300));
	const asked = history?.asked ?? 0;
	const novelty = 1 / (1 + asked);
	const scores = history?.scores ?? [];
	const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
	const weakness = avg === null ? 1 : avg < 40 ? 2.4 : avg < 60 ? 1.7 : avg < 75 ? 1.25 : 1;
	return base * novelty * weakness;
}

function shuffle<T>(items: T[], random: () => number): T[] {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[items[i], items[j]] = [items[j]!, items[i]!];
	}
	return items;
}

/** Weighted sampling without replacement (Efraimidis–Spirakis keys). */
function weightedPick<T>(items: readonly T[], weight: (t: T) => number, count: number, random: () => number): T[] {
	return items
		.map((item) => ({ item, key: Math.pow(Math.max(random(), 1e-12), 1 / Math.max(weight(item), 1e-9)) }))
		.sort((a, b) => b.key - a.key)
		.slice(0, count)
		.map((x) => x.item);
}

/** A verbatim excerpt of at most `cap` characters, at paragraph boundaries;
 *  a long section yields a random window (a different one on a repeat). */
export function excerptOf(text: string, cap: number, random: () => number): string {
	if (text.length <= cap) return text;
	const paragraphs = text.split(/\n\s*\n/);
	const starts: number[] = [];
	let at = 0;
	for (const p of paragraphs) { starts.push(at); at += p.length + 2; }
	const candidates = starts.map((s, i) => ({ s, i })).filter(({ s }) => s <= text.length - cap * 0.6);
	const pick = candidates.length ? candidates[Math.floor(random() * candidates.length)]! : { s: 0, i: 0 };
	let out = "";
	for (let i = pick.i; i < paragraphs.length; i++) {
		const next = out ? `${out}\n\n${paragraphs[i]}` : paragraphs[i]!;
		if (next.length > cap) break;
		out = next;
	}
	return (out || text.slice(pick.s, pick.s + cap)).trim();
}

export interface PlanOptions {
	closed: number;
	open: number;
	random?: () => number;
	/** Total excerpt budget across all slots (characters). */
	excerptBudget?: number;
	now?: string;
}

/**
 * Draw the exam: closed + open slots over every section of every material,
 * breadth first, weighted, shuffled. Returns the slots (in answer order)
 * and the history updated with this plan (asks counted now — a drawn
 * section was put in front of him, whatever happens next).
 */
export function planExam(
	materials: readonly Material[],
	state: CoverageState,
	options: PlanOptions,
): { planId: string; slots: ExamSlot[]; state: CoverageState; sectionCount: number } {
	const random = options.random ?? Math.random;
	const total = Math.max(0, Math.floor(options.closed)) + Math.max(0, Math.floor(options.open));
	const pool = materials.flatMap((m) => studySections(m.sections).map((s) => ({ m, s })));
	if (total === 0 || pool.length === 0) return { planId: "", slots: [], state, sectionCount: pool.length };
	const hist = (m: Material, s: MaterialSection) => state.materials[m.key]?.sections[s.key];
	const weight = (x: { m: Material; s: MaterialSection }) => sectionWeight(x.s.text.length, hist(x.m, x.s));

	// Breadth first: each section at most once per round.
	const picks: { m: Material; s: MaterialSection; repeat: boolean }[] = [];
	let round = 0;
	while (picks.length < total) {
		const need = total - picks.length;
		const chosen = weightedPick(pool, weight, Math.min(need, pool.length), random);
		for (const c of chosen) picks.push({ ...c, repeat: round > 0 });
		round += 1;
	}

	const kinds = shuffle([...Array(Math.floor(options.closed)).fill("closed"), ...Array(Math.floor(options.open)).fill("open")] as ("closed" | "open")[], random);
	const order = shuffle(picks.map((_, i) => i), random);
	const cap = Math.max(900, Math.min(3200, Math.floor((options.excerptBudget ?? 60000) / total)));
	const slots: ExamSlot[] = order.map((pi, index) => {
		const p = picks[pi]!;
		return {
			slot: index + 1,
			kind: kinds[index]!,
			material: p.m.key,
			materialLabel: p.m.label,
			section: p.s.key,
			title: p.s.number ? `${p.s.number} ${p.s.title}` : p.s.title,
			firstPage: p.s.firstPage,
			lastPage: p.s.lastPage,
			excerpt: excerptOf(p.s.text, cap, random),
			repeat: p.repeat,
		};
	});

	const now = options.now ?? new Date().toISOString();
	const planId = `plan-${now.replace(/[^0-9]/g, "").slice(0, 14)}-${Math.floor(random() * 1e8).toString(36)}`;
	const next: CoverageState = { version: 1, materials: { ...state.materials }, plans: { ...state.plans } };
	for (const m of materials) {
		next.materials[m.key] = { label: m.label, sections: { ...(next.materials[m.key]?.sections ?? {}) } };
	}
	for (const slot of slots) {
		const sections = next.materials[slot.material]!.sections;
		const prev = sections[slot.section] ?? { asked: 0, scores: [] };
		sections[slot.section] = { ...prev, asked: prev.asked + 1, lastAskedAt: now };
	}
	next.plans[planId] = { createdAt: now, slots: slots.map((s) => ({ slot: s.slot, material: s.material, section: s.section })) };
	const planIds = Object.keys(next.plans).sort((a, b) => next.plans[a]!.createdAt.localeCompare(next.plans[b]!.createdAt));
	for (const old of planIds.slice(0, Math.max(0, planIds.length - PLAN_MEMORY))) delete next.plans[old];
	return { planId, slots, state: next, sectionCount: pool.length };
}

/** Fold one plan's per-slot scores into the section history. Unknown plan
 *  or slot, non-integer or out-of-range scores, and already-scored slots
 *  are reported and skipped. */
export function recordScores(
	state: CoverageState,
	planId: string,
	scores: readonly { slot: number; score: number }[],
): { state: CoverageState; recorded: number; problems: string[] } {
	const plan = state.plans[planId];
	if (!plan) return { state, recorded: 0, problems: [`Unknown planId "${planId}" — use the id exam_plan returned.`] };
	const next: CoverageState = { version: 1, materials: { ...state.materials }, plans: { ...state.plans } };
	const done = new Set(plan.scored ?? []);
	const problems: string[] = [];
	let recorded = 0;
	for (const { slot, score } of scores) {
		const target = plan.slots.find((s) => s.slot === slot);
		if (!target) { problems.push(`slot ${slot} is not in this plan.`); continue; }
		if (!Number.isInteger(score) || score < 1 || score > 100) { problems.push(`slot ${slot}: score must be an integer from 1 to 100.`); continue; }
		if (done.has(slot)) { problems.push(`slot ${slot} was already recorded.`); continue; }
		const material = next.materials[target.material] ?? { label: target.material, sections: {} };
		const sections = { ...material.sections };
		const prev = sections[target.section] ?? { asked: 1, scores: [] };
		sections[target.section] = { ...prev, scores: [...prev.scores, score].slice(-SCORE_MEMORY) };
		next.materials[target.material] = { ...material, sections };
		done.add(slot);
		recorded += 1;
	}
	next.plans[planId] = { ...plan, scored: [...done].sort((a, b) => a - b) };
	return { state: next, recorded, problems };
}

/** Coverage of one material so far: how many study sections were ever asked. */
export function coverageSummary(material: Material, state: CoverageState): { sections: number; asked: number; neverAsked: string[] } {
	const study = studySections(material.sections);
	const hist = state.materials[material.key]?.sections ?? {};
	const never = study.filter((s) => !(hist[s.key]?.asked)).map((s) => (s.number ? `${s.number} ${s.title}` : s.title));
	return { sections: study.length, asked: study.length - never.length, neverAsked: never };
}
