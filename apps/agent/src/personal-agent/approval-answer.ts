import { DateTime, Effect, Option } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import { approvalPathLog } from "../approval/approval-log.ts";
import {
  statusOfApproval,
  withdrawnNotice,
} from "../approval/approval-status.ts";
import {
  approvedCallsOf,
  holdsStoredActions,
  withLineSelection,
} from "../approval/pending-approval.ts";
import type {
  ApprovedToolCall,
  PendingApproval,
} from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import { Channel } from "../channels/channel.ts";
import { Files } from "../file/files.ts";
import { Journal } from "../journal/journal.ts";
import type { ServerAnswer } from "../mcp/mcp-server-question.ts";
import type { OwnerId } from "../owner-id.ts";
import type { RecordedOutcome } from "../proactive/proactive-outcomes.ts";
import { AgentStorage } from "./agent-storage.ts";
import { answerWithoutResultTurn } from "./answer-without-result-turn.ts";
import {
  channelAnswerTimeoutMillis,
  editApprovalMessage,
} from "./approval-message-edit.ts";
import {
  answerWithApprovalResult,
  approvalRunOf,
  recordApprovedCallSteps,
} from "./approval-result-turn.ts";
import { approvalStatusRowOf } from "./approval-status-row.ts";
import { hasExternalEffect, runApprovedCall } from "./approved-call.ts";
import type { ApprovalAnswerSettings } from "./approved-call.ts";
import { stoppedByChangedTargets } from "./changed-targets.ts";
import { Conversation } from "./conversation.ts";
import { recordApprovalAnswerMetric } from "./friction-metrics.ts";
import { storeGrantOf } from "./grant-of-press.ts";
import { Inbox } from "./inbox.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";
import {
  recordOutcomeMetric,
  recordOutcomeOfProposalAnswer,
} from "./outcome-records.ts";
import { pressMatchOf, pressNoticeOf } from "./press-match.ts";
import type { MatchedPress } from "./press-match.ts";

const appendApprovalStatus = Effect.fnUntraced(function* appendApprovalStatus(
  eventId: string,
  pendingApprovalId: string
) {
  const pendingApprovals = yield* PendingApprovals;
  const conversation = yield* Conversation;
  const answered = yield* pendingApprovals.byId(pendingApprovalId);
  if (Option.isNone(answered)) {
    return;
  }
  const status = statusOfApproval(answered.value);
  if (status !== undefined) {
    const actionRuns = yield* ProposalActionRuns;
    yield* conversation.append({
      eventId,
      recordedAs: `${eventId}:approval-status`,
      rows: [
        approvalStatusRowOf(
          answered.value,
          status,
          yield* actionRuns.endedRunOf(answered.value)
        ),
      ],
    });
  }
});

interface AnsweredPress {
  readonly ownerId: OwnerId;
  readonly settings: ApprovalAnswerSettings;
  readonly event: ApprovalAnsweredEvent;
  readonly approval: PendingApproval;
  readonly match: MatchedPress;
}

const answerPending = Effect.fnUntraced(function* answerPending({
  settings,
  event,
  approval,
  match,
}: AnsweredPress) {
  const pendingApprovals = yield* PendingApprovals;
  const { pendingApprovalId } = approval;
  const accepted = yield* pendingApprovals.answerPending({
    eventId: event.eventId,
    pendingApprovalId,
    kind: approval.kind,
    answer: event.answer,
    answeredChannel: event.channel,
    runsCalls: match.runsCalls,
    selectedChoice: match.selectedChoice,
    lineSelection: match.lineSelection,
    selectionSize: match.selectionSize,
    serverAnswer: match.run.serverAnswer?.answer,
  });
  if (!accepted) {
    yield* approvalPathLog({
      pendingApprovalId,
      step: "answer_lost_to_another_press",
    });
    return Option.none();
  }
  const files = yield* Files;
  yield* files.carryTextReads(approval.turnEventId, event.eventId);
  const outcome = yield* recordOutcomeOfProposalAnswer({
    approval,
    event,
    runsCalls: match.runsCalls,
    responseWindowMillis: settings.behavior.proactiveResponseWindowMillis,
  });
  const toRun = match.runsCalls
    ? yield* pendingApprovals.byId(pendingApprovalId)
    : Option.none<PendingApproval>();
  if (
    Option.isNone(toRun) ||
    (yield* stoppedByChangedTargets(settings, event.eventId, toRun.value))
  ) {
    yield* appendApprovalStatus(event.eventId, pendingApprovalId);
    return Option.some({ toRun: Option.none<PendingApproval>(), outcome });
  }
  if (event.answer === "always") {
    yield* storeGrantOf(event.eventId, toRun.value);
  }
  const [firstCall] = approvedCallsOf(toRun.value);
  if (holdsStoredActions(approval) && firstCall !== undefined) {
    const actionRuns = yield* ProposalActionRuns;
    yield* actionRuns.start(pendingApprovalId, firstCall.actionIndex);
  }
  return Option.some({ toRun, outcome });
});

interface ButtonAnswer extends Omit<
  Parameters<typeof recordApprovalAnswerMetric>[0],
  "result" | "path"
> {
  readonly runsCalls: boolean;
  readonly serverAnswer?: ServerAnswer | undefined;
}

const recordButtonAnswerMetric = ({
  runsCalls,
  serverAnswer,
  ...answer
}: ButtonAnswer) =>
  recordApprovalAnswerMetric({
    ...answer,
    result:
      runsCalls && serverAnswer?.action !== "decline" ? "approved" : "rejected",
    path: "button",
  });

const storedAnswerOf = (approval: PendingApproval) =>
  holdsStoredActions(approval)
    ? { selectedChoice: approval.selectedChoice ?? undefined }
    : { serverAnswer: approval.serverAnswer ?? undefined };

interface RunningCall {
  readonly eventId: string;
  readonly approval: PendingApproval;
  readonly calls: readonly ApprovedToolCall[];
  readonly position: number;
}

const recordCallOutcome = Effect.fnUntraced(function* recordCallOutcome(
  { eventId, approval, calls, position }: RunningCall,
  outcome: ApprovalRunOutcome
) {
  const pendingApprovals = yield* PendingApprovals;
  const actionRuns = yield* ProposalActionRuns;
  const { pendingApprovalId } = approval;
  const run = { eventId, pendingApprovalId, outcome };
  const call = calls[position];
  if (holdsStoredActions(approval) && call !== undefined) {
    yield* actionRuns.settle({ ...run, actionIndex: call.actionIndex });
  }
  if (call !== undefined) {
    yield* recordApprovedCallSteps(eventId, call, outcome);
  }
  const next = calls[position + 1];
  if (outcome.result === "executed" && next !== undefined) {
    yield* actionRuns.start(pendingApprovalId, next.actionIndex);
    return "next_call_started" as const;
  }
  yield* holdsStoredActions(approval)
    ? pendingApprovals.settleApproved(run)
    : pendingApprovals.recordRun(run);
  yield* appendApprovalStatus(eventId, pendingApprovalId);
  return "run_ended" as const;
});

const runAndRecordCall = Effect.fnUntraced(function* runAndRecordCall(
  { settings, match }: AnsweredPress,
  running: RunningCall,
  call: ApprovedToolCall
) {
  const { database } = yield* AgentStorage;
  const startedAt = yield* DateTime.now;
  const outcome = yield* runApprovedCall(settings, running.approval, {
    ...match.run,
    call,
  });
  yield* approvalPathLog({
    pendingApprovalId: running.approval.pendingApprovalId,
    step: "run_finished",
    toolName: call.toolName,
    result: outcome.result,
    durationMillis:
      DateTime.toEpochMillis(yield* DateTime.now) -
      DateTime.toEpochMillis(startedAt),
  });
  return yield* database.transaction(() => recordCallOutcome(running, outcome));
});

const answerThenRunCalls = Effect.fnUntraced(function* answerThenRunCalls(
  press: AnsweredPress
) {
  const { database } = yield* AgentStorage;
  const answered = yield* database.transaction(() => answerPending(press));
  if (Option.isNone(answered)) {
    return Option.none();
  }
  const { toRun, outcome } = answered.value;
  if (Option.isNone(toRun)) {
    return Option.some({ outcome });
  }
  const approval = toRun.value;
  const calls = approvedCallsOf(approval);
  for (const [position, call] of calls.entries()) {
    const ended = yield* runAndRecordCall(
      press,
      { eventId: press.event.eventId, approval, calls, position },
      call
    );
    if (ended === "run_ended") {
      break;
    }
  }
  return Option.some({ outcome });
});

const answerAndRun = Effect.fnUntraced(function* answerAndRun(
  unmatched: Omit<AnsweredPress, "match">
) {
  const { settings, event, approval } = unmatched;
  const { database } = yield* AgentStorage;
  const match = pressMatchOf(event, approval);
  if (match._tag === "OtherKind") {
    yield* approvalPathLog({
      pendingApprovalId: approval.pendingApprovalId,
      step: "press_does_not_answer_this_kind",
    });
    return Option.none<RecordedOutcome>();
  }
  const press = { ...unmatched, match };
  const answered =
    match.runsCalls && (yield* hasExternalEffect(settings, approval))
      ? yield* answerThenRunCalls(press)
      : yield* database.transaction(() => answerThenRunCalls(press));
  if (Option.isNone(answered)) {
    return Option.none<RecordedOutcome>();
  }
  yield* recordButtonAnswerMetric({
    ownerId: unmatched.ownerId,
    eventId: event.eventId,
    approval: withLineSelection(approval, match.lineSelection),
    selectedChoice: match.selectedChoice,
    runsCalls: match.runsCalls,
    serverAnswer: match.run.serverAnswer?.answer,
  });
  return answered.value.outcome;
});

const lostCallPositionOf = Effect.fnUntraced(function* lostCallPositionOf(
  approval: PendingApproval,
  calls: readonly ApprovedToolCall[]
) {
  if (!holdsStoredActions(approval)) {
    return 0;
  }
  const actionRuns = yield* ProposalActionRuns;
  const started = yield* actionRuns.startedIndexOf(approval.pendingApprovalId);
  return Math.max(
    0,
    calls.findIndex(({ actionIndex }) => Option.contains(started, actionIndex))
  );
});

const settleLostRun = Effect.fnUntraced(function* settleLostRun(
  ownerId: OwnerId,
  event: ApprovalAnsweredEvent
) {
  const { database } = yield* AgentStorage;
  const pendingApprovals = yield* PendingApprovals;
  const found = yield* pendingApprovals.byId(event.pendingApprovalId);
  if (Option.isNone(found) || found.value.state !== "approved") {
    return;
  }
  const approval = found.value;
  yield* approvalPathLog({
    pendingApprovalId: event.pendingApprovalId,
    step: "lost_run_set_unconfirmed",
  });
  const calls = approvedCallsOf(approval);
  const position = yield* lostCallPositionOf(approval, calls);
  yield* database.transaction(() =>
    recordCallOutcome(
      { eventId: event.eventId, approval, calls, position },
      { result: "unconfirmed" }
    )
  );
  yield* recordButtonAnswerMetric({
    ownerId,
    eventId: event.eventId,
    approval,
    runsCalls: true,
    ...storedAnswerOf(approval),
  });
});

const answeredByEvent = Effect.fnUntraced(function* answeredByEvent(
  event: ApprovalAnsweredEvent
) {
  const journal = yield* Journal;
  return (yield* journal.readForEvent(event.eventId)).some(
    ({ record }) => record._tag === "ApprovalAnswered"
  );
});

const answerPress = Effect.fnUntraced(function* answerPress(
  ownerId: OwnerId,
  settings: ApprovalAnswerSettings,
  event: ApprovalAnsweredEvent
) {
  const pendingApprovals = yield* PendingApprovals;
  const channel = yield* Channel;
  const approval = yield* pendingApprovals.byId(event.pendingApprovalId);
  const notice = pressNoticeOf(event, approval, yield* DateTime.now);
  if (settings.acknowledgedPresses?.delete(event.pressId) !== true) {
    const pressAnswered = yield* channel
      .answerPress({
        pressId: event.pressId,
        ...(notice === undefined ? {} : { notice }),
      })
      .pipe(Effect.timeoutOption(channelAnswerTimeoutMillis));
    if (Option.isNone(pressAnswered)) {
      yield* Effect.logWarning("The Channel did not answer the press in time", {
        pendingApprovalId: event.pendingApprovalId,
      });
    }
  }
  if (notice !== undefined || Option.isNone(approval)) {
    yield* approvalPathLog({
      pendingApprovalId: event.pendingApprovalId,
      step: "press_found_no_open_approval",
    });
    if (notice === withdrawnNotice) {
      yield* editApprovalMessage(event.pendingApprovalId, event);
    }
    return false;
  }
  const outcome = yield* answerAndRun({
    ownerId,
    settings,
    event,
    approval: approval.value,
  });
  if (Option.isSome(outcome)) {
    yield* recordOutcomeMetric(ownerId, outcome.value);
  }
  return yield* answeredByEvent(event);
});

export const handleApprovalAnswered = Effect.fnUntraced(
  function* handleApprovalAnswered(
    ownerId: OwnerId,
    settings: ApprovalAnswerSettings,
    event: ApprovalAnsweredEvent
  ) {
    const inbox = yield* Inbox;
    const alreadyAnswered = yield* answeredByEvent(event);
    if (alreadyAnswered) {
      yield* settleLostRun(ownerId, event);
    }
    const answered =
      alreadyAnswered || (yield* answerPress(ownerId, settings, event));
    if (answered) {
      yield* editApprovalMessage(event.pendingApprovalId, event);
    }
    if (answered && (yield* answerWithoutResultTurn(event))) {
      return;
    }
    const ran = yield* approvalRunOf(event, answered);
    if (Option.isNone(ran)) {
      yield* inbox.markDone([event]);
      return;
    }
    yield* answerWithApprovalResult({
      ownerId,
      settings,
      event,
      approval: ran.value,
    });
  }
);
