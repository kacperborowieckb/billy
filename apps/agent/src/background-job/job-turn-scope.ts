import type { Effect } from "effect";

import type { BrowserTaskToolServices } from "../browser-task/browser-task-tool.ts";
import type { FileExtractor } from "../file/file-extractor.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { ListedRead } from "./approved-reads.ts";
import type { NewestWords } from "./job-steering.ts";

export interface JobTurnServices extends Pick<
  BrowserTaskToolServices,
  "browserEngine" | "browserTaskQueue" | "modelGateway"
> {
  readonly extractor: FileExtractor["Service"];
  readonly recordExtractUsage: (
    eventId: string,
    modelId: string,
    usage: Usage
  ) => Effect.Effect<void>;
}

export interface JobTurnScope {
  readonly jobId: string;
  readonly eventId: string;
  readonly deadlineAtMillis: number;
  readonly ownerWords: string;
  readonly newestWords: NewestWords;
  readonly approvedReads: readonly ListedRead[];
  readonly trustLevel: () => TrustLevel;
  readonly isJobRunning: Effect.Effect<boolean>;
  readonly isJobMoneySpent: Effect.Effect<boolean>;
  readonly onMessageWaits: () => void;
  readonly hasFormCard: () => boolean;
}
