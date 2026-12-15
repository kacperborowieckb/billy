import { DateTime, Effect, Option } from "effect";

import { NoToolInput, ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { setTimeZoneToolName } from "../preferences/set-time-zone-tool.ts";
import { listedScheduleOf } from "./schedule-presentation.ts";
import type { ScheduleToolServices } from "./schedule-tool-services.ts";

export const listSchedulesToolName = "list_schedules";

export const schedulesNotListedMessage =
  "The Schedules could not be listed. Tell the Owner that you could not look at their Schedules.";

export const noTimeZoneForListMessage = `The time zone of the Owner is not known, so the Schedules cannot be shown in local time. Ask the Owner where they live or for their time zone, call ${setTimeZoneToolName}, and then list the Schedules.`;

export const listSchedulesTool = (
  { schedules, ownerTimeZone, progress, redactor }: ScheduleToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: listSchedulesToolName,
      ability: {
        group: "Schedules",
        hint: "List the active Schedules with their times.",
        core: true,
      },
      description:
        "List the active Schedules of the Owner, the earliest first. Each has its id, its Action (SendText with its text, or RunPrompt with its prompt), optional Note id, and local due weekday, date, and time. A repeating Schedule shows its rule. A Schedule that is done or cancelled is not listed. When the Owner asks what Reminders they have, give the local weekday, date, and time of each. An empty list means that the Owner has no active Schedule.",
      inputSchema: NoToolInput,
      callClass: "Read",
      failureMessage: schedulesNotListedMessage,
      work: Effect.fnUntraced(function* listActiveEffect() {
        const timeZone = yield* ownerTimeZone;
        if (Option.isNone(timeZone)) {
          return yield* new ToolFailed({
            message: noTimeZoneForListMessage,
          });
        }
        const active = yield* schedules.listActive;
        return {
          timeZone: DateTime.zoneToString(timeZone.value),
          schedules: active.map((schedule) =>
            listedScheduleOf(schedule, timeZone.value)
          ),
        };
      }),
    }
  );
