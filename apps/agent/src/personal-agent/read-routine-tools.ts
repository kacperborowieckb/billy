import { routinesToolName } from "../routine/routine-tool-names.ts";
import { routinesTool } from "../routine/routines-tool.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";
import { scheduleToolServicesOf } from "./schedule-tool-services-of.ts";

export const readRoutineTools = (
  eventId: string,
  services: OwnerMessageToolServices
) => ({
  [routinesToolName]: routinesTool(
    {
      routines: services.routines,
      coaching: {
        preferences: services.preferences,
        signals: services.coachingSignals,
      },
      undos: services.undos,
      progress: services.progress,
      redactor: services.redactor,
      ownerTimeZone: scheduleToolServicesOf(services, "proactive")
        .ownerTimeZone,
    },
    eventId
  ),
});
