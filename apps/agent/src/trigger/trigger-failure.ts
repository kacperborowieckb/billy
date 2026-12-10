import type { ScriptFailureKind } from "../code-mode/script-failure.ts";
import type { McpCallOutcome } from "../mcp/mcp-hub-contract.ts";
import type { TriggerPauseReason } from "./trigger-values.ts";

type HubFailureKind = Extract<
  McpCallOutcome,
  { readonly _tag: "Failed" }
>["reason"];

export type CheckFailureKind =
  | ScriptFailureKind
  | HubFailureKind
  | "not_a_source"
  | "not_a_read"
  | "account_changed"
  | "service_error"
  | "page_unread"
  | "result_too_large"
  | "unknown_tracker"
  | "too_many_rows"
  | "check_died";

const pauseReasons: Readonly<
  Record<CheckFailureKind, TriggerPauseReason | "temporary">
> = {
  not_connected: "lost_access",
  needs_sign_in: "lost_access",
  insufficient_scope: "lost_access",
  account_changed: "account_changed",
  unknown_tracker: "tracker_deleted",
  definition_changed: "broken_check",
  not_a_source: "broken_check",
  not_a_read: "broken_check",
  input_unsupported: "broken_check",
  result_too_large: "broken_check",
  too_many_rows: "broken_check",
  script_threw: "broken_check",
  invalid_outcome: "broken_check",
  cpu_limit: "broken_check",
  subrequest_limit: "broken_check",
  network_blocked: "broken_check",
  timed_out: "temporary",
  failed: "temporary",
  service_error: "temporary",
  page_unread: "temporary",
  check_died: "temporary",
};

const fixesItselfOnAPage: ReadonlySet<CheckFailureKind> = new Set([
  "script_threw",
]);

export const pauseReasonOf = (
  kind: CheckFailureKind,
  { readsAPage }: { readonly readsAPage: boolean }
) => {
  const reason =
    readsAPage && fixesItselfOnAPage.has(kind)
      ? "temporary"
      : pauseReasons[kind];
  return reason === "temporary" ? undefined : reason;
};
