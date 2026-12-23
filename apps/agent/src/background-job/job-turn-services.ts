import { Effect } from "effect";

import { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import { BrowserEngine } from "../browser/browser-engine.ts";
import { FileExtractor } from "../file/file-extractor.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import type { JobTurnServices } from "./job-turn-scope.ts";

export const jobTurnServices = Effect.gen(function* jobTurnServicesEffect() {
  const ledger = yield* UsageLedger;
  return {
    extractor: yield* FileExtractor,
    modelGateway: yield* ModelGateway,
    browserEngine: yield* BrowserEngine,
    browserTaskQueue: yield* BrowserTaskQueue,
    recordExtractUsage: (eventId, modelId, usage) =>
      ledger
        .record({ task: "file_extract", eventId }, modelId, usage)
        .pipe(Effect.orDie),
  } satisfies JobTurnServices;
});
