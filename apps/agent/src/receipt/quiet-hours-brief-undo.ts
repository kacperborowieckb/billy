import { Effect, Option, Schema } from "effect";

import type { Journal } from "../journal/journal.ts";
import { moveBriefToNewQuietHoursEnd } from "../schedule/brief.ts";
import type { Schedules } from "../schedule/schedules.ts";
import { QuietHoursSchema } from "../time/quiet-hours.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import type { UndoInverse } from "./undo-inverse.ts";

export interface QuietHoursBriefServices {
  readonly schedules: Schedules["Service"];
  readonly journal: Journal["Service"];
  readonly defaultQuietHours: QuietHours;
}

const endOf = (storedValue: string) =>
  Schema.decodeUnknownOption(Schema.fromJsonString(QuietHoursSchema))(
    storedValue
  ).pipe(Option.map(({ end }) => end));

export const moveBriefBackWithQuietHours = Effect.fnUntraced(
  function* moveBriefBackWithQuietHours(
    { schedules, journal, defaultQuietHours }: QuietHoursBriefServices,
    inverse: Extract<UndoInverse, { _tag: "RestorePreference" }>,
    eventId: string
  ) {
    const changedEnd = endOf(inverse.after.value);
    const earlierEnd =
      inverse.earlier === undefined
        ? Option.some(defaultQuietHours.end)
        : endOf(inverse.earlier.value);
    if (Option.isNone(changedEnd) || Option.isNone(earlierEnd)) {
      return;
    }
    yield* moveBriefToNewQuietHoursEnd(
      { schedules, journal },
      { oldEnd: changedEnd.value, newEnd: earlierEnd.value, eventId }
    );
  }
);
