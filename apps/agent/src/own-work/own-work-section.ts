import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { settingsWith } from "../settings/settings-names.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { ownWorkState } from "./own-work-state.ts";
import { ownWorkPauseMeaning, resumeCommand } from "./own-work-text.ts";

export const ownWorkSection = Effect.fnUntraced(function* ownWorkSection(
  behavior: BehaviorConfig
) {
  const { mode, since } = yield* ownWorkState;
  if (mode === "on") {
    return [];
  }
  const timeZone = yield* ownerTimeZone(behavior);
  const sinceText = Option.match(since, {
    onNone: () => "",
    onSome: (instant) =>
      ` since ${localTimeOf(
        instant,
        Option.getOrElse(timeZone, () => DateTime.zoneMakeNamedUnsafe("UTC"))
      )}`,
  });
  return [
    `The Owner paused your own work${sinceText}. ${ownWorkPauseMeaning} So never say that you will do such work before the Owner resumes it. When the Owner sets such work now, say that it starts only after the resume. To resume, the Owner taps Resume, sends ${resumeCommand}, or asks you, and then you call ${settingsWith("own_work")}.`,
  ];
});
