/**
 * The Exam sheet Core plugin (Simone's fork) against the REAL host seams:
 * catalog + manifest admission, problem-type preparation (schema hygiene,
 * frozen definition), the posing tool's parameters, input refinement and
 * the saved-contract submission validation.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { parsePluginManifest } from "../src/core/plugins.ts";
import {
	preparePluginProblemType,
	createPluginProblemParameters,
	validatePluginProblemInput,
	validatePluginProblemSubmission,
	readPluginProblemSnapshot,
	type PluginProblemTypeDefinition,
} from "../src/core/plugin-problems.ts";
import { validatePluginSchema } from "../src/core/plugin-validation.ts";

const root = new URL("../", import.meta.url);
const require = createRequire(import.meta.url);
const backend = require("../plugins/exam-sheet/src/backend.cjs") as {
	activate(ctx: unknown): () => void;
	practiceInstructions: string;
};

function registered(): { definition: PluginProblemTypeDefinition; instructions: { agents: string[]; text: string } } {
	let definition: PluginProblemTypeDefinition | undefined;
	let instructions: { agents: string[]; text: string } | undefined;
	backend.activate({
		registerProblemType(d: PluginProblemTypeDefinition) { definition = d; return () => {}; },
		registerInstructions(i: { agents: string[]; text: string }) { instructions = i; return () => {}; },
	});
	return { definition: definition!, instructions: instructions! };
}

const input = {
	statement: "Exam simulation: 2 closed + 1 open on chapters 1–2. No hints; results after you submit.",
	mode: "composition",
	modelSolution: "1. A, C — …\n2. B — …\n3. HMAC nests two keyed hashes …",
	payload: {
		items: [
			{ id: "q1", kind: "closed", topic: "ECB", prompt: "The advantages of the ECB mode are:", options: [{ key: "A", text: "parallel encryption" }, { key: "B", text: "identical blocks encrypt differently" }, { key: "C", text: "random access to blocks" }], correct: ["A", "C"] },
			{ id: "q2", kind: "closed", topic: "Signatures", prompt: "Which key creates a digital signature?", options: [{ key: "A", text: "the receiver's public key" }, { key: "B", text: "the sender's private key" }], correct: ["B"] },
			{ id: "q3", kind: "open", topic: "HMAC", prompt: "Why is HMAC not simply H(K || m)?" },
		],
	},
};

test("the catalog ships exam-sheet and its manifest is admissible", () => {
	const catalog = JSON.parse(fs.readFileSync(new URL("core-plugins.json", root), "utf8")) as string[];
	assert.ok(catalog.includes("exam-sheet"));
	const appVersion = (JSON.parse(fs.readFileSync(new URL("package.json", root), "utf8")) as { version: string }).version;
	const manifest = parsePluginManifest(JSON.parse(fs.readFileSync(new URL("plugins/exam-sheet/manifest.json", root), "utf8")), "exam-sheet", appVersion);
	assert.equal(manifest.backend, "backend.cjs");
	assert.equal(manifest.main, "main.js");
	assert.ok(fs.existsSync(new URL("plugins/exam-sheet/package-lock.json", root)), "plugins:setup needs a lockfile");
});

test("the host prepares the problem type and its posing tool", () => {
	const { definition, instructions } = registered();
	const prepared = preparePluginProblemType(definition);
	assert.equal(prepared.tool.toolName, "exam_sheet");
	assert.ok(Object.isFrozen(prepared.problemSchema));
	const schema = validatePluginSchema(createPluginProblemParameters(prepared));
	assert.equal(schema.Check(input), true);
	assert.equal(schema.Check({ ...input, payload: { items: [{ ...input.payload.items[0], kind: "essay" }] } }), false);
	assert.deepEqual(instructions.agents, ["practice"]);
	assert.match(instructions.text, /ONE `exam_sheet` problem/);
});

test("input refinement accepts a sound sheet and refuses a broken key", () => {
	const prepared = preparePluginProblemType(registered().definition);
	assert.equal(validatePluginProblemInput(prepared, { chatId: "c", input }).ok, true);
	const broken = { ...input, payload: { items: [{ ...input.payload.items[0], correct: ["Z"] }] } };
	const refused = validatePluginProblemInput(prepared, { chatId: "c", input: broken });
	assert.equal(refused.ok, false);
});

test("the saved contract validates submissions with the plugin's refinement", () => {
	const prepared = preparePluginProblemType(registered().definition);
	const saved = readPluginProblemSnapshot({
		protocolVersion: 1, problemId: "p1", pluginId: "exam-sheet", typeId: "exam-sheet", label: "Exam sheet", contractVersion: 1,
		input, problemSchema: prepared.problemSchema, submissionSchema: prepared.submissionSchema,
		requiresSubmissionRefinement: true, requiresProcessing: true,
	});
	assert.ok(saved);
	const good = { answers: [{ id: "q1", selected: ["A", "C"] }, { id: "q2", selected: [] }, { id: "q3", text: "Length extension…" }] };
	assert.equal(validatePluginProblemSubmission(saved!, { chatId: "c", submission: good }, prepared).ok, true);
	const bad = { answers: [{ id: "q1", selected: ["Q"] }] };
	assert.equal(validatePluginProblemSubmission(saved!, { chatId: "c", submission: bad }, prepared).ok, false);
});
