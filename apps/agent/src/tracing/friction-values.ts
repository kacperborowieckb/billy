export const frictionKinds = ["approval_answer", "untapped_call"] as const;

export type FrictionKind = (typeof frictionKinds)[number];

export const approvalAnswerResults = [
  "approved",
  "rejected",
  "expired",
] as const;

export type ApprovalAnswerResult = (typeof approvalAnswerResults)[number];

export const approvalAnswerPaths = ["button", "expiry"] as const;

export type ApprovalAnswerPath = (typeof approvalAnswerPaths)[number];
