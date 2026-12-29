import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { FileExtractor } from "../file/file-extractor.ts";
import type { Extraction } from "../file/file-extractor.ts";
import {
  isTooLongToRead,
  lacksDuration,
  lacksPageCount,
} from "../file/file-limits.ts";
import { Files } from "../file/files.ts";
import type { FileExtract } from "../file/files.ts";
import { stubbedPartCountOf } from "../file/stubbed-extract.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { AgentStorage } from "./agent-storage.ts";
import { turnEventOf } from "./burst.ts";
import type { Burst } from "./burst.ts";
import { Inbox } from "./inbox.ts";
import type { OwnerMessageEvent } from "./inbox.ts";
import { reachedCostLimit } from "./owner-cost-limit-gate.ts";

const recordUsage = Effect.fnUntraced(function* recordUsage(
  eventId: string,
  { modelId, usage }: Pick<Extraction, "modelId" | "usage">
) {
  const ledger = yield* UsageLedger;
  yield* ledger.record({ task: "file_extract", eventId }, modelId, usage);
});

const failed: FileExtract = { state: "failed" };

const extractOf = ({ text, reachedOutputLimit }: Extraction): FileExtract => {
  if (reachedOutputLimit) {
    return { state: "too_large" };
  }
  return text === "" ? failed : { state: "done", text };
};

const extractionOf = Effect.fnUntraced(function* extractionOf(
  eventId: string,
  behavior: BehaviorConfig
) {
  const files = yield* Files;
  const extractor = yield* FileExtractor;
  const file = yield* files.ofSourceEvent(eventId);
  if (
    file === undefined ||
    file.extractState !== "pending" ||
    file.kind === "text"
  ) {
    return Option.none<FileExtract>();
  }
  if (isTooLongToRead(file)) {
    return Option.some<FileExtract>({ state: "too_large" });
  }
  if (lacksPageCount(file) || lacksDuration(file)) {
    return Option.some(failed);
  }
  if ((yield* reachedCostLimit(behavior)) !== undefined) {
    return Option.none<FileExtract>();
  }
  const bytes = yield* files.bytesOf(file.fileId, file.version);
  if (Option.isNone(bytes)) {
    return Option.some(failed);
  }
  return yield* extractor
    .extract({
      eventId,
      kind: file.kind,
      bytes: bytes.value,
      mediaType: file.mediaType,
      durationSeconds: file.durationSeconds,
    })
    .pipe(
      Effect.tap((extraction) => recordUsage(eventId, extraction)),
      Effect.map((extraction) => Option.some(extractOf(extraction))),
      Effect.catchTag("ExtractionFailed", (error) =>
        recordUsage(eventId, error).pipe(
          Effect.andThen(Effect.logWarning("A File was not read", error)),
          Effect.as(Option.some(failed))
        )
      )
    );
});

const readFileOf = Effect.fnUntraced(function* readFileOf(
  { eventId, file }: OwnerMessageEvent,
  behavior: BehaviorConfig
) {
  const { database } = yield* AgentStorage;
  const files = yield* Files;
  const inbox = yield* Inbox;
  if (file === undefined || file.extractState !== "pending") {
    return;
  }
  const extraction = yield* extractionOf(eventId, behavior);
  if (Option.isNone(extraction)) {
    return;
  }
  const extract = extraction.value;
  yield* database.transaction(() =>
    files
      .recordExtract(file.fileId, extract)
      .pipe(
        Effect.andThen(
          extract.state === "done" && file.trustLevel === "owner"
            ? inbox.appendTranscript(eventId, extract.text)
            : Effect.void
        )
      )
  );
});

export const readBurstFiles = Effect.fnUntraced(function* readBurstFiles(
  burst: Burst,
  behavior: BehaviorConfig
) {
  if (burst.every(({ file }) => file?.extractState !== "pending")) {
    return burst;
  }
  const inbox = yield* Inbox;
  yield* Effect.forEach(burst, (event) => readFileOf(event, behavior), {
    discard: true,
  });
  const [first, ...rest] = yield* inbox.ownerMessagesWithIds(
    burst.map(({ eventId }) => eventId)
  );
  return first === undefined ? burst : ([first, ...rest] satisfies Burst);
});

export const recordBurstTextReads = Effect.fnUntraced(
  function* recordBurstTextReads(burst: Burst) {
    const files = yield* Files;
    const turnEventId = turnEventOf(burst).eventId;
    yield* Effect.forEach(
      burst.flatMap(({ file }) =>
        file?.extractState === "done" && stubbedPartCountOf(file) === undefined
          ? [file.fileId]
          : []
      ),
      (fileId) => files.recordTextRead(fileId, turnEventId),
      { discard: true }
    );
  }
);
