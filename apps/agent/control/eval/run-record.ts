import type { AgentObservation, Exchange } from "../../eval/eval-contract.ts";
import type { OwnerLabel } from "./owner-label.ts";

export interface OwnerRecord extends Pick<
  AgentObservation,
  | "toolCalls"
  | "scriptReads"
  | "mcpCalls"
  | "notes"
  | "profile"
  | "openProfileQuestionFact"
  | "outcomeLabels"
  | "nightReviewSteps"
  | "goalPlans"
  | "quietLooks"
  | "reminders"
  | "pages"
> {
  readonly exchanges: readonly Exchange[];
}

export type RunRecord = Readonly<Record<OwnerLabel, OwnerRecord>>;

export const ownerRecordOf = (
  exchanges: readonly Exchange[],
  {
    toolCalls,
    scriptReads,
    mcpCalls,
    notes,
    profile,
    openProfileQuestionFact,
    outcomeLabels,
    nightReviewSteps,
    goalPlans,
    quietLooks,
    reminders,
    pages,
  }: AgentObservation
): OwnerRecord => ({
  exchanges,
  toolCalls,
  scriptReads,
  mcpCalls,
  notes,
  profile,
  ...(openProfileQuestionFact === undefined ? {} : { openProfileQuestionFact }),
  outcomeLabels,
  nightReviewSteps,
  goalPlans,
  quietLooks,
  reminders,
  pages,
});
