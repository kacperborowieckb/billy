export const storedScriptToolName = "stored_scripts";

export const lookForStoredScriptToolName = "look_for_stored_script";

export const startStoredScriptToolName = "start_stored_script";

export const storedScriptStates = [
  "proposed",
  "active",
  "paused",
  "stopped",
] as const;

export type StoredScriptState = (typeof storedScriptStates)[number];

export const storedScriptRunStates = ["running", "done", "failed"] as const;

export type StoredScriptRunState = (typeof storedScriptRunStates)[number];

export const maxStoredScriptLabelCharacters = 40;
