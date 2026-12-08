import { changeRoutineTool } from "./change-routine-tool.ts";
import {
  changeRoutineToolName,
  routinesToolName,
} from "./routine-tool-names.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import { routinesTool } from "./routines-tool.ts";

export const routineToolsOf = (
  services: RoutineToolServices,
  eventId: string,
  turnHasOwnerWords: boolean
) => ({
  [routinesToolName]: routinesTool(services, eventId),
  [changeRoutineToolName]: changeRoutineTool(
    services,
    eventId,
    turnHasOwnerWords
  ),
});
