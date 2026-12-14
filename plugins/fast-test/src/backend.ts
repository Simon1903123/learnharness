import type { PluginBackendContext } from "learnharness-plugin-api";
import { practiceInstructions, problemDefinition, readPayload, readSubmission, scoreTest, validateQuestions } from "./contract.ts";

export function activate(ctx: PluginBackendContext): () => void {
  const unregisterProblem = ctx.registerProblemType({
    ...problemDefinition,
    validateProblem(context) {
      return validateQuestions(context.input.payload);
    },
    validateSubmission(context) {
      try {
        readSubmission(context.submission, readPayload(context.input.payload).questions.length);
        return undefined;
      } catch (error) { return [(error as Error).message]; }
    },
    processSubmission(context) {
      const payload = readPayload(context.input.payload);
      const result = scoreTest(payload, readSubmission(context.submission, payload.questions.length));
      return { ...result };
    },
  });
  const unregisterInstructions = ctx.registerInstructions({ agents: ["practice"], text: practiceInstructions });
  return () => {
    try { unregisterInstructions(); } finally { unregisterProblem(); }
  };
}
