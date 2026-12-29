import { Effect, Schema } from "effect";
import type { DateTime, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { WorkLogRun } from "./work-log-entries.ts";
import { workLogOpField } from "./work-log-input-fields.ts";
import { OlderThan, outputOfPage } from "./work-log-output.ts";
import { workLogToolName } from "./work-log-tool-names.ts";
import type { WorkLog } from "./work-log.ts";

export const workLogNotReadMessage =
  "The Work Log could not be read. Nothing changed.";

const ReadWorkLogInput = Schema.Struct({
  op: workLogOpField("read"),
  olderThan: Schema.optionalKey(OlderThan),
});

export interface ReadWorkLogServices extends RecordedToolServices {
  readonly workLog: WorkLog["Service"];
  readonly behavior: BehaviorConfig;
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone>>;
}

export const readWorkLogTool = (
  {
    workLog,
    behavior,
    ownerTimeZone,
    eventId,
    progress,
    redactor,
  }: ReadWorkLogServices,
  run: WorkLogRun
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: workLogToolName,
      description:
        "{olderThan?}: what earlier runs of this repeated work recorded, the newest first. Your input has the newest entries already.",
      inputSchema: ReadWorkLogInput,
      callClass: "Read",
      failureMessage: workLogNotReadMessage,
      work: Effect.fnUntraced(function* work({ olderThan }) {
        return outputOfPage(
          yield* workLog.pageForRun(run, olderThan, {
            behavior,
            timeZone: yield* ownerTimeZone,
          })
        );
      }),
    }
  );
