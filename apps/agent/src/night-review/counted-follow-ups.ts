import { DateTime, Effect, Option } from "effect";

import type { LabelledFollowUp } from "../proactive/proactive-labels.ts";
import type { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { namedTimeZone } from "../time/time-zone.ts";
import { countedDays } from "./follow-up-patterns.ts";
import type { ClearFollowUp } from "./follow-up-patterns.ts";

export interface CountedFollowUp
  extends ClearFollowUp, Pick<LabelledFollowUp, "eventId" | "windowEndsAt"> {}

export const countedFollowUps = Effect.fnUntraced(function* countedFollowUps(
  proactiveMessages: Pick<
    ProactiveMessages["Service"],
    "followUpsWithClearLabel"
  >,
  currentTimeZone: DateTime.TimeZone
) {
  const firstInstant = DateTime.subtract(yield* DateTime.now, {
    days: countedDays,
  });
  const labelled =
    yield* proactiveMessages.followUpsWithClearLabel(firstInstant);
  return labelled.map(
    ({
      eventId,
      windowEndsAt,
      sentAt,
      sentTimeZone,
      useful,
    }): CountedFollowUp => ({
      eventId,
      windowEndsAt,
      useful,
      sentAt: DateTime.makeUnsafe(sentAt),
      timeZone: Option.fromNullishOr(sentTimeZone).pipe(
        Option.flatMap(namedTimeZone),
        Option.getOrElse(() => currentTimeZone)
      ),
    })
  );
});
