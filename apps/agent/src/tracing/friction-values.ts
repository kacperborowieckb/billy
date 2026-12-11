export const frictionKinds = [
  "approval_answer",
  "untapped_call",
  "denied_call",
] as const;

export type FrictionKind = (typeof frictionKinds)[number];

export const approvalAnswerResults = [
  "approved",
  "rejected",
  "expired",
] as const;

export type ApprovalAnswerResult = (typeof approvalAnswerResults)[number];

export const approvalAnswerPaths = ["button", "expiry"] as const;

export type ApprovalAnswerPath = (typeof approvalAnswerPaths)[number];

export const denyCodes = [
  "blocked_tool",
  "review_stopped",
  "change_limit",
  "operator_secret",
  "review_refused",
  "review_asked_without_owner",
  "other_connection",
  "url_not_found",
  "owner_turn_only",
  "outside_instruction",
  "outside_manifest",
] as const;

export type DenyCode = (typeof denyCodes)[number];
