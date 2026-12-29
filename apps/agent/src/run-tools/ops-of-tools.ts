import { fileOps, filesToolName } from "../file/file-tool-names.ts";
import { noteOps, notesToolName } from "../notes/notes-tool-names.ts";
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
  [filesToolName, fileOps],
  [workLogToolName, workLogOps],
]);
