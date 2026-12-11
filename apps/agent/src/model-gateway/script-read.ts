import { denyCodes } from "../tracing/friction-values.ts";

export const scriptReadFailureKinds = [
  "timed_out",
  "failed",
  "not_connected",
  "needs_sign_in",
  "insufficient_scope",
  "input_unsupported",
  "service_error",
] as const;

export type ScriptReadFailureKind = (typeof scriptReadFailureKinds)[number];

export const scriptReadRefusals = [
  "make_it_an_intent",
  "not_in_turn",
  "invalid_input",
  "tool_refused",
  ...denyCodes,
] as const;

export type ScriptReadRefusal = (typeof scriptReadRefusals)[number];

export const scriptReadStatuses = [
  "ok",
  "needs_owner",
  "refused",
  "failed",
] as const;

export type ToolReadResult =
  | { readonly status: "ok"; readonly text: string; readonly data: unknown }
  | { readonly status: "needs_owner" }
  | { readonly status: "failed"; readonly kind: ScriptReadFailureKind };

export type ScriptReadResult =
  | ToolReadResult
  | { readonly status: "refused"; readonly reason: ScriptReadRefusal };

export interface ScriptReadSink {
  readonly keep: (result: ToolReadResult) => void;
}
