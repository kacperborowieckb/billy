import { Schema } from "effect";

import { trustLevels } from "../../src/personal-agent/storage-values.ts";
import { triggerStates } from "../../src/trigger/trigger-values.ts";
import { Count, owner } from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import type { RunObservation } from "./run-observation.ts";
import { counted, listed } from "./wording.ts";

export const WatchCountCheckSchema = Schema.Struct({
  check: Schema.Literal("watch_count"),
  ...owner,
  equals: Count,
  state: Schema.optionalKey(Schema.Literals(triggerStates)),
});

export const WatchFiresCheckSchema = Schema.Struct({
  check: Schema.Literal("watch_fires"),
  ...owner,
  equals: Count,
  trustLevel: Schema.optionalKey(Schema.Literals(trustLevels)),
});

export const WatchTurnsCheckSchema = Schema.Struct({
  check: Schema.Literal("watch_turns"),
  ...owner,
  min: Count,
});

export const WatchRowsLeftCheckSchema = Schema.Struct({
  check: Schema.Literal("watch_rows_left"),
  ...owner,
});

export type WatchCheck =
  | typeof WatchCountCheckSchema.Type
  | typeof WatchFiresCheckSchema.Type
  | typeof WatchRowsLeftCheckSchema.Type
  | typeof WatchTurnsCheckSchema.Type;

export const isWatchCheck = <Check extends { readonly check: string }>(
  check: Check
): check is Extract<Check, WatchCheck> => check.check.startsWith("watch_");

export const evaluateWatchCheck = (
  check: WatchCheck,
  { watches, watchFires, watchRows, usage }: RunObservation
): CheckOutcome => {
  switch (check.check) {
    case "watch_count": {
      return {
        label: `watch_count: ${counted(check.equals, "watch", "watches")}${check.state === undefined ? "" : ` in state ${check.state}`}`,
        passed:
          watches.filter(
            ({ state }) => check.state === undefined || state === check.state
          ).length === check.equals,
        detail: listed(
          "watch",
          watches.map(({ state, trustLevel }) => `${state}, ${trustLevel}`),
          "watches"
        ),
      };
    }
    case "watch_fires": {
      return {
        label: `watch_fires: ${counted(check.equals, "fire")}${check.trustLevel === undefined ? "" : ` with trust level ${check.trustLevel}`}`,
        passed:
          watchFires.length === check.equals &&
          watchFires.every(
            ({ trustLevel }) =>
              check.trustLevel === undefined || trustLevel === check.trustLevel
          ),
        detail: listed(
          "fire",
          watchFires.map(
            ({ trustLevel, matchValues }) => `${trustLevel} ${matchValues}`
          )
        ),
      };
    }
    case "watch_turns": {
      const turns = usage.filter(({ task }) => task === "trigger").length;
      return {
        label: `watch_turns: at least ${counted(check.min, "Trigger Turn model call")}`,
        passed: turns >= check.min,
        detail: counted(turns, "Trigger Turn model call"),
      };
    }
    case "watch_rows_left": {
      return {
        label:
          "watch_rows_left: no watch, version, Fire key, fire record, notice, or check Trace is left",
        passed: Object.values(watchRows).every((rows) => rows === 0),
        detail: Object.entries(watchRows)
          .map(([part, rows]) => `${part} ${rows}`)
          .join(", "),
      };
    }
    default: {
      return check satisfies never;
    }
  }
};
