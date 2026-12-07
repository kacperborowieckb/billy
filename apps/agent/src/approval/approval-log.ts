import { Effect } from "effect";

import type { ApprovalRunOutcome } from "./approval-answering.ts";

export interface ApprovalPathStep {
  readonly pendingApprovalId: string;
  readonly step:
    | "press_found_no_open_approval"
    | "answer_lost_to_another_press"
    | "run_finished"
    | "run_could_not_start"
    | "run_failed_unexpectedly"
    | "lost_run_set_unconfirmed"
    | "message_has_nothing_to_edit"
    | "result_turn_without_tools"
    | "press_does_not_answer_this_kind"
    | "press_acknowledged_at_once"
    | "target_changed_before_run";
  readonly toolName?: string;
  readonly result?: ApprovalRunOutcome["result"];
  readonly reason?: string;
  readonly durationMillis?: number;
}

export const approvalPathLog = (step: ApprovalPathStep) =>
  Effect.logInfo("Approval path").pipe(Effect.annotateLogs({ ...step }));
