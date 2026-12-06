import {
  changeRoutineToolName,
  routinesToolName,
} from "./change-routine-tool-name.ts";
import { changeRoutineTool } from "./change-routine-tool.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import { routinesTool } from "./routines-tool.ts";

export const routineToolsOf = (
  services: RoutineToolServices,
  eventId: string
) => ({
  [routinesToolName]: routinesTool(services, eventId),
  [changeRoutineToolName]: changeRoutineTool(services, eventId),
});
