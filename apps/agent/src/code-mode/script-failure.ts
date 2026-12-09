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
