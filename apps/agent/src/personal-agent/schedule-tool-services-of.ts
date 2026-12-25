import { Effect } from "effect";

import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { mutedAmong } from "../proactive/muted-open-loops.ts";
import { briefScheduleIdOf } from "../schedule/brief.ts";
import type { ScheduleToolServices } from "../schedule/schedule-tool-services.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";

export const scheduleToolServicesOf = (
  {
    schedules,
    journal,
    preferences,
    notes,
    behavior,
    undos,
    progress,
    redactor,
  }: Pick<
    OwnerMessageToolServices,
    | "behavior"
    | "journal"
    | "notes"
    | "preferences"
    | "progress"
    | "redactor"
    | "schedules"
    | "undos"
  >,
  turnOrigin: ScheduleToolServices["turnOrigin"]
): ScheduleToolServices => ({
  schedules,
  dailyBriefId: briefScheduleIdOf({ journal }),
  notes,
  ownerTimeZone: ownerTimeZone(behavior).pipe(
    Effect.provideService(OwnerPreferences, preferences),
    Effect.orDie
  ),
  mutedAmong: (noteIds) => mutedAmong({ preferences, notes }, noteIds),
  undos,
  progress,
  redactor,
  maxActiveScheduledTasks: behavior.maxActiveScheduledTasks,
  maxActiveAgentSchedules: behavior.maxActiveAgentSchedules,
  turnOrigin,
});
