import { Option } from "effect";

import type { ProactiveMessageKind } from "../personal-agent/storage-values.ts";
import type { Schedule } from "../schedule/schedule.ts";

export const proactiveMessageKindOf = (
  {
    action,
    setBy,
    scheduleId,
  }: Pick<Schedule, "action" | "setBy" | "scheduleId">,
  briefId: Option.Option<string>
): ProactiveMessageKind | undefined => {
  if (action._tag === "CheckIn") {
    return "check_in";
  }
  if (action._tag === "Coach") {
    return "coaching";
  }
  if (action._tag === "QuietLook" || action._tag === "PlannedJob") {
    return "goal";
  }
  if (action._tag !== "RunPrompt" || setBy !== "agent") {
    return undefined;
  }
  return Option.contains(briefId, scheduleId) ? "brief" : "follow_up";
};
