import { Option } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import type {
  carriedStartReasons,
  startReasons,
} from "../personal-agent/storage-values.ts";

export type StartReason = (typeof startReasons)[number];

export type CarriedStartReason = (typeof carriedStartReasons)[number];

export interface StartTrust {
  readonly ownTrustLevel: TrustLevel;
  readonly startReason: Option.Option<StartReason>;
}

export const ownerStart: StartTrust = {
  ownTrustLevel: "owner",
  startReason: Option.none(),
};

export const ownOutsideTextStart: StartTrust = {
  ownTrustLevel: "untrusted",
  startReason: Option.some("own_outside_text"),
};

export const carriedStart = (reason: CarriedStartReason): StartTrust => ({
  ownTrustLevel: "owner",
  startReason: Option.some(reason),
});

export const carriedReasonsOfStart = ({
  startReason,
}: StartTrust): readonly CarriedStartReason[] =>
  Option.match(startReason, {
    onNone: () => [],
    onSome: (reason) => (reason === "own_outside_text" ? [] : [reason]),
  });

export const isSameStart = (left: StartTrust, right: StartTrust) =>
  left.ownTrustLevel === right.ownTrustLevel &&
  Option.getOrNull(left.startReason) === Option.getOrNull(right.startReason);

export const keptStartTrust = (
  recorded: StartTrust,
  current: StartTrust
): StartTrust => {
  if (Option.isNone(current.startReason)) {
    return current;
  }
  if (
    recorded.ownTrustLevel === "untrusted" ||
    current.ownTrustLevel === "untrusted"
  ) {
    return ownOutsideTextStart;
  }
  return Option.isSome(recorded.startReason) ? recorded : current;
};
