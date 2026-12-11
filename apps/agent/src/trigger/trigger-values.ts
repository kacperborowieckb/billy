import { lookForStoredScriptToolName } from "../stored-script/stored-script-values.ts";

export const triggerStates = [
  "proposed",
  "active",
  "paused",
  "ended",
  "stopped",
] as const;

export type TriggerState = (typeof triggerStates)[number];

export const triggerPauseReasons = [
  "lost_access",
  "account_changed",
  "tracker_deleted",
  "broken_check",
] as const;

export type TriggerPauseReason = (typeof triggerPauseReasons)[number];

export const triggerNoticeKinds = [
  "ended",
  ...triggerPauseReasons,
  "unchecked",
] as const;

export type TriggerNoticeKind = (typeof triggerNoticeKinds)[number];

export const uncheckedNoticeAfterHours = 24;

export const recordRetrySeconds = 3600;

export const pageWatchPollSeconds = 3600;

export const pageWatchPauseAfterHours = 72;

export const maxActivePageWatches = 10;

export const triggerNoticeStates = ["waiting", "sending"] as const;

export const triggerDays = 30;

export const maxTriggerLabelCharacters = 40;

export const maxTriggerWhenCharacters = 120;

export const maxFireKeyCharacters = 200;

export const maxTriggerReadCharacters = 500_000;

export const maxTriggerReadArgumentCharacters = 2000;

export const triggerToolName = "triggers";

export const lookForWatchToolName = "look_for_watch";

export const startWatchToolName = "start_watch";

export const triggerCheckEventPrefix = "trigger-check:";

export const triggerUsageEventPrefix = "trigger-usage:";

export const watchCardToolNames: ReadonlySet<string> = new Set([
  triggerToolName,
  lookForWatchToolName,
  startWatchToolName,
  lookForStoredScriptToolName,
]);

export const matchedWatchMarker =
  "Code found a match for these watches in a file of this message of the Owner.";
