export const storedScriptRunFailures = [
  "read_failed",
  "script_threw",
  "too_many_intents",
  "tool_gone",
  "outside_manifest",
  "intent_refused",
  "intent_failed",
  "paused",
] as const;

export type StoredScriptRunFailure = (typeof storedScriptRunFailures)[number];

const failureReasons = {
  read_failed: "its read did not work, so it changed nothing",
  script_threw: "its Script failed, so it changed nothing",
  too_many_intents:
    "it asked for more changes than one run may make, so it changed nothing",
  tool_gone:
    "it asks for a tool from before an update of Billy, so it does not work any more and changed nothing",
  outside_manifest:
    "it asked for a change that its card does not allow, so it changed nothing",
  intent_refused: "code refused one of its changes",
  intent_failed: "one of its changes failed",
  paused: "my own work was paused, so it changed nothing",
} as const satisfies Record<StoredScriptRunFailure, string>;

export const runFailedText = (label: string, failure: StoredScriptRunFailure) =>
  `"${label}" did not run as approved: ${failureReasons[failure]}.`;

export const ranText = (label: string, waitingCards: number) =>
  waitingCards === 0
    ? `"${label}" ran.`
    : `"${label}" ran. Some changes wait for your tap.`;

export const costLimitSkipText = (label: string, resetsAtText: string) =>
  `I skipped "${label}": your cost limit is reached. It resets at ${resetsAtText}.`;
