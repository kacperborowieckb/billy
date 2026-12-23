import { Cause, Effect } from "effect";

import type { WakeReason, WakeSubject } from "./wake-reason-values.ts";
import { WakeReasons } from "./wake-reasons.ts";

interface Wake<SubjectsFailure, SubjectsServices> {
  readonly eventId: string;
  readonly subjects: Effect.Effect<
    readonly WakeSubject[],
    SubjectsFailure,
    SubjectsServices
  >;
}

export const recordWake =
  <SubjectsFailure, SubjectsServices>({
    eventId,
    subjects,
  }: Wake<SubjectsFailure, SubjectsServices>) =>
  <Failure, Services>(run: Effect.Effect<WakeReason, Failure, Services>) =>
    Effect.gen(function* recordWakeEffect() {
      const reasons = yield* WakeReasons;
      const end = (ending: WakeReason) =>
        subjects.pipe(
          Effect.flatMap((woken) => reasons.end(eventId, woken, ending))
        );
      yield* reasons.open(eventId, yield* subjects);
      yield* run.pipe(
        Effect.tapCause((cause) =>
          Cause.hasInterruptsOnly(cause) ? Effect.void : end("failed")
        ),
        Effect.flatMap(end)
      );
    });
