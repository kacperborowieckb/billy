import { DateTime, Effect } from "effect";

import { markUntrustedContent } from "../notes/note.ts";
import { watchedServiceOf } from "./trigger-card.ts";
import { endDayText } from "./trigger-text.ts";
import type { TriggerPauseReason } from "./trigger-values.ts";
import type { StoredTrigger } from "./triggers.ts";
import type { TriggerToolServices } from "./watch-drafts.ts";

export const liveStateOf = Effect.fnUntraced(function* liveStateOf({
  state,
  endsAt,
}: StoredTrigger) {
  const now = DateTime.formatIso(yield* DateTime.now);
  return (state === "active" || state === "paused") && endsAt <= now
    ? "ended"
    : state;
});

export const labelForModel = ({ label, trustLevel }: StoredTrigger) =>
  trustLevel === "untrusted" ? markUntrustedContent(label) : label;

export const whenForModel = ({ whenLine, trustLevel }: StoredTrigger) =>
  trustLevel === "untrusted" ? markUntrustedContent(whenLine) : whenLine;

const pausedBecauseTexts: Readonly<Record<TriggerPauseReason, string>> = {
  lost_access: "Billy lost access to the service",
  account_changed: "the service was connected again",
  tracker_deleted: "a watched Tracker was deleted",
  broken_check: "the check stopped working",
};

export const listWatches = Effect.fnUntraced(function* listWatches(
  { triggers, condition, mcp }: TriggerToolServices,
  includeStopped: boolean
) {
  const timeZone = yield* condition.timeZone;
  return {
    watches: yield* Effect.forEach(
      yield* includeStopped ? triggers.listEveryWatch : triggers.listWatches,
      (trigger) =>
        liveStateOf(trigger).pipe(
          Effect.map((state) => ({
            watchId: trigger.triggerId,
            label: labelForModel(trigger),
            when: whenForModel(trigger),
            lastDay: endDayText(trigger, timeZone),
            state,
            ...(trigger.pausedFor === null
              ? {}
              : { pausedBecause: pausedBecauseTexts[trigger.pausedFor] }),
            ...(trigger.read === undefined
              ? {}
              : {
                  service: watchedServiceOf(
                    mcp.catalog,
                    trigger.read.connection
                  ).name,
                }),
          }))
        )
    ),
  };
});
