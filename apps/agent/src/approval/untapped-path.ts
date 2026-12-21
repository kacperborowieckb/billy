import type { GateDecision } from "./tool-gate.ts";

export const untappedPaths = [
  "call_class",
  "undoable_change",
  "private_addition",
  "auto_review",
  "bounded_read",
  "own_account_read",
  "found_url",
  "follow_up",
  "owner_words",
  "grant",
] as const;

export type UntappedPath = (typeof untappedPaths)[number];

const untappedPathOfDecision: Readonly<
  Record<GateDecision["_tag"], UntappedPath | undefined>
> = {
  Run: "call_class",
  RunBoundedRead: "bounded_read",
  RunOwnAccountRead: "own_account_read",
  RunFoundUrl: "found_url",
  RunGranted: "grant",
  RunUndoableChange: "undoable_change",
  RunPrivateAddition: "private_addition",
  CheckOwnerAsked: "private_addition",
  RunFollowUp: "follow_up",
  RunInOwnerWords: "owner_words",
  CheckOwnerWords: "owner_words",
  AskReviewer: undefined,
  AskOwner: undefined,
  Deny: undefined,
};

export const untappedPathOf = ({ _tag }: GateDecision) =>
  untappedPathOfDecision[_tag];
