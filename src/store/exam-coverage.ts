/**
 * The exam-coverage history adapter (Simone's fork): one JSON file at the
 * data dir. Unreadable or malformed content reads as an empty history —
 * coverage is a convenience, never a reason to fail an exam.
 */
import fs from "node:fs";
import path from "node:path";
import { EXAM_COVERAGE_FILE } from "../../config.ts";
import { emptyCoverage, readCoverage, type CoverageState, type ExamCoverageStore } from "../core/exam-coverage.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";

export function createExamCoverageStore(file: string = EXAM_COVERAGE_FILE): ExamCoverageStore {
	return {
		read(): CoverageState {
			try {
				return readCoverage(JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ file, "utf8")));
			} catch {
				return emptyCoverage();
			}
		},
		write(state: CoverageState): void {
			fs.mkdirSync(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
			writeFileAtomicSync(file, JSON.stringify(state));
		},
	};
}

export const examCoverageStore = createExamCoverageStore();
