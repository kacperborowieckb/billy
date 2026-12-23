import {
  browseAfterPrivateTextReason,
  browseGoalNotOwnerWordsReason,
  browseUrlNotFoundReason,
} from "../approval/browse-request.ts";
import {
  noSummaryRefusal,
  proposalLimitText,
} from "../approval/draft-approval.ts";
import {
  changeWithoutOwnerWordsReason,
  fileTextChangeReason,
  lastingChangeWithoutOwnerReason,
  operatorSecretChangeReason,
  outsideStandingInstructionReason,
  ownerTurnOnlyReason,
  reviewStoppedReason,
  standingInstructionWithoutTapReason,
  unaskedChangeLimitReason,
  untrustedCallToAnotherConnectionReason,
  urlNotFoundWithoutOwnerReason,
} from "../approval/tool-gate.ts";
import { refusedByReviewStart } from "../auto-review/turn-review.ts";
import { toolNotInTurnReason } from "../model-gateway/call-runner.ts";
import { undecidedCallReason } from "../model-gateway/remote-caller-guard.ts";
import { unexpectedToolFailureMessage } from "../model-gateway/tool-failed.ts";
import {
  noOpenLoopEnd,
  openLoopNotClosedMessage,
} from "../notes/close-open-loop-tool.ts";
import {
  unknownEditedNoteStart,
  unknownNotesStart,
} from "../notes/note-tool-failure-message.ts";
import { dueTimeNotReadableText } from "../notes/open-loop-input.ts";
import {
  inBothLinkListsText,
  noteNotUpdatedMessage,
  nothingToUpdateMessage,
} from "../notes/update-note-tool.ts";
import { agentScheduleLimitText } from "../schedule/active-agent-schedule-limit-reached.ts";
import {
  checkInScheduleMessage,
  coachScheduleMessage,
} from "../schedule/active-schedule.ts";
import { scheduledTaskLimitText } from "../schedule/active-scheduled-task-limit-reached.ts";
import { scheduleNotCancelledMessage } from "../schedule/cancel-schedule-tool.ts";
import {
  newDueAndRepeatGivenMessage,
  newDueTimeInThePastMessage,
  noTimeZoneForChangeMessage,
  nothingToChangeMessage,
  scheduleNotChangedMessage,
} from "../schedule/change-schedule-tool.ts";
import { notOpenLoopsStart } from "../schedule/not-open-loops.ts";
import { noActiveScheduleStart } from "../schedule/schedule-presentation.ts";
import {
  dueAndRepeatGivenMessage,
  dueTimeInThePastMessage,
  followUpNeedsOpenLoopsMessage,
  mutedOpenLoopsStart,
  noDueGivenMessage,
  noTimeZoneForScheduleMessage,
  scheduleChangedSinceSetMessage,
  scheduleNotSetMessage,
} from "../schedule/set-schedule-tool.ts";

export const gateFailureCodes = [
  ["review_refused", refusedByReviewStart],
  ["review_stopped", reviewStoppedReason],
  ["change_limit", unaskedChangeLimitReason],
  ["operator_secret", operatorSecretChangeReason],
  ["owner_turn_only", ownerTurnOnlyReason],
  ["review_asked_without_owner", changeWithoutOwnerWordsReason],
  ["review_asked_without_owner", lastingChangeWithoutOwnerReason],
  ["review_asked_without_owner", fileTextChangeReason],
  ["other_connection", untrustedCallToAnotherConnectionReason],
  ["other_connection", browseAfterPrivateTextReason],
  ["url_not_found", urlNotFoundWithoutOwnerReason],
  ["url_not_found", browseUrlNotFoundReason],
  ["outside_instruction", outsideStandingInstructionReason],
  ["outside_instruction", standingInstructionWithoutTapReason],
  ["outside_instruction", browseGoalNotOwnerWordsReason],
  ["too_many_offers", proposalLimitText],
  ["no_summary_for_approval", noSummaryRefusal],
  ["tool_not_in_turn", toolNotInTurnReason],
  ["not_allowed", undecidedCallReason],
] as const;

export const localChangeFailureCodes = [
  ["time_in_past", dueTimeInThePastMessage],
  ["time_in_past", newDueTimeInThePastMessage],
  ["invalid_due_time", "is not a real local date and time in the form"],
  ["no_time_zone", noTimeZoneForScheduleMessage],
  ["no_time_zone", noTimeZoneForChangeMessage],
  ["no_time_zone", dueTimeNotReadableText],
  ["no_due_time", noDueGivenMessage],
  ["due_and_repeat_given", dueAndRepeatGivenMessage],
  ["due_and_repeat_given", newDueAndRepeatGivenMessage],
  ["nothing_to_change", nothingToChangeMessage],
  ["nothing_to_change", nothingToUpdateMessage],
  ["linked_and_unlinked", inBothLinkListsText],
  ["not_found", unknownNotesStart],
  ["not_found", unknownEditedNoteStart],
  ["not_found", noActiveScheduleStart],
  ["no_open_loop", noOpenLoopEnd],
  ["no_open_loop", notOpenLoopsStart],
  ["muted_open_loop", mutedOpenLoopsStart],
  ["follow_up_needs_open_loops", followUpNeedsOpenLoopsMessage],
  ["follow_up_limit", agentScheduleLimitText],
  ["scheduled_task_limit", scheduledTaskLimitText],
  ["state_changed", scheduleChangedSinceSetMessage],
  ["code_owned_schedule", checkInScheduleMessage],
  ["code_owned_schedule", coachScheduleMessage],
  ["internal_error", scheduleNotSetMessage],
  ["internal_error", scheduleNotChangedMessage],
  ["internal_error", scheduleNotCancelledMessage],
  ["internal_error", openLoopNotClosedMessage],
  ["internal_error", noteNotUpdatedMessage],
  ["internal_error", unexpectedToolFailureMessage],
] as const;
