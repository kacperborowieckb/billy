import { grantOps, grantsToolName } from "../approval/grants-tool-names.ts";
import {
  backgroundJobOps,
  backgroundJobsToolName,
} from "../background-job/background-jobs-tool-names.ts";
import { fileOps, filesToolName } from "../file/file-tool-names.ts";
import { goalOps, goalsToolName } from "../goal-plan/goals-tool-names.ts";
import {
  connectionOps,
  connectionsToolName,
} from "../mcp/connections-tool-names.ts";
import { noteOps, notesToolName } from "../notes/notes-tool-names.ts";
import { deviceOps, devicesToolName } from "../pairing/devices-tool-names.ts";
import { changeOps, changesToolName } from "../receipt/changes-tool-names.ts";
import { routineOps, routinesToolName } from "../routine/routine-tool-names.ts";
import {
  scheduleOps,
  schedulesToolName,
} from "../schedule/schedules-tool-names.ts";
import { settingOps, settingsToolName } from "../settings/settings-names.ts";
import {
  workLogOps,
  workLogToolName,
} from "../work-log/work-log-tool-names.ts";

export const opsOfTools: ReadonlyMap<string, readonly string[]> = new Map<
  string,
  readonly string[]
>([
  [settingsToolName, settingOps],
  [notesToolName, noteOps],
  [schedulesToolName, scheduleOps],
  [filesToolName, fileOps],
  [workLogToolName, workLogOps],
  [routinesToolName, routineOps],
  [goalsToolName, goalOps],
  [backgroundJobsToolName, backgroundJobOps],
  [changesToolName, changeOps],
  [grantsToolName, grantOps],
  [connectionsToolName, connectionOps],
  [devicesToolName, deviceOps],
]);
