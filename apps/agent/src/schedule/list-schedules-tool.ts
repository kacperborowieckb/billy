import { DateTime, Effect, Option, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { setTimeZoneCall } from "../settings/settings-names.ts";
import { listedScheduleOf } from "./schedule-presentation.ts";
import type { ScheduleToolServices } from "./schedule-tool-services.ts";
import { scheduleOpField } from "./schedules-input-fields.ts";
import { schedulesToolName } from "./schedules-tool-names.ts";

const ListSchedulesInput = Schema.Struct({ op: scheduleOpField("list") });

export const schedulesNotListedMessage =
  "The Schedules could not be listed. Tell the Owner that you could not look at their Schedules.";

export const noTimeZoneForListMessage = `The time zone of the Owner is not known, so the Schedules cannot be shown in local time. Ask the Owner where they live or for their time zone, call ${setTimeZoneCall}, and then list the Schedules.`;

export const listSchedulesTool = (
  { schedules, ownerTimeZone, progress, redactor }: ScheduleToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: schedulesToolName,
      description:
        "{}: the active Schedules, the earliest first, with their ids, actions, and local times.",
      inputSchema: ListSchedulesInput,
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
