import { Data } from "effect";

export const scriptFailureKinds = [
  "network_blocked",
  "cpu_limit",
  "subrequest_limit",
  "timed_out",
  "script_threw",
  "invalid_outcome",
] as const;

export type ScriptFailureKind = (typeof scriptFailureKinds)[number];

export class ScriptFailed extends Data.TaggedError("ScriptFailed")<{
  readonly kind: ScriptFailureKind;
  readonly message: string;
}> {}

const runtimeMessageKinds: readonly (readonly [RegExp, ScriptFailureKind])[] = [
  [/not permitted to access the internet/iu, "network_blocked"],
  [/exceeded CPU time limit/iu, "cpu_limit"],
  [/too many subrequests/iu, "subrequest_limit"],
];

export const failureKindOfMessage = (message: string): ScriptFailureKind =>
  runtimeMessageKinds.find(([pattern]) => pattern.test(message))?.[1] ??
  "script_threw";

const failureAdvice: Readonly<Record<ScriptFailureKind, string>> = {
  network_blocked:
    "A Script has no network. Read only the api and run the Script again.",
  cpu_limit:
    "The Script used more CPU time than a Script may. Write a simpler Script and run it again.",
  subrequest_limit:
    "The Script made more read calls than a Script may. Read each Tracker once, make fewer api.call reads, compute in memory, and run it again.",
  timed_out:
    "The Script waited longer than a Script may: a Script with api.call waits until the end of the reply, else a short time. Make fewer reads, use no timers, and run it again.",
  script_threw: "Fix the Script and run it again.",
  invalid_outcome:
    "The run must return either { values, intents? } with JSON values and Intents { tool, input }, or { noData: { kind, trackerIds } } with declared Tracker ids. Fix the Script and run it again.",
};

export const failureMessageOf = ({ kind, message }: ScriptFailed) =>
  `The Script failed with ${kind}: ${message}. ${failureAdvice[kind]}`;
