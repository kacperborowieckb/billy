import { DateTime, Effect, Option, Schema } from "effect";

import { markDraftsFromFileText } from "../approval/file-text-approvals.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import { instantOfLocalDueTime } from "../time/local-due-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import {
  callsOfJob,
  callsOfJobStep,
  expiredCallsText,
} from "./job-call-outcomes.ts";
import { withdrawPartCardsOf } from "./job-cards-withdraw.ts";
import { waitsAfterStep } from "./job-owner-wait.ts";
import type { JobTurnEnd } from "./job-turn-target.ts";
import {
  FinishJobInput,
  finishJobToolName,
  KeepWorkingInputOf,
  keepWorkingToolName,
} from "./job-turn-tools.ts";
import type { NewWait } from "./job-waits.ts";
import {
  noTimeZoneRefusal,
  WaitUntilInputOf,
  waitUntilToolName,
} from "./wait-until-tool.ts";
import type { WaitUntilInput } from "./wait-until-tool.ts";

export interface JobTurnCommit {
  readonly job: BackgroundJob;
  readonly stepNumber: number;
  readonly eventId: string;
  readonly drafts: readonly DraftApproval[];
  readonly trust: TurnTrust;
  readonly steeringRead: number;
  readonly behavior: BehaviorConfig;
  readonly onMessageWaits: () => void;
}

export const noEndingToolReason = `The step ended with no call of ${keepWorkingToolName}, ${waitUntilToolName}, or ${finishJobToolName}`;

export type JobTurnEnding =
  | { readonly _tag: "Continue"; readonly notepad: string }
  | { readonly _tag: "Finish"; readonly result: string }
  | ({ readonly _tag: "Wait" } & WaitUntilInput)
  | { readonly _tag: "Failed"; readonly reason: string };

const decodeJsonWith =
  <Value>(schema: Schema.Codec<Value, unknown>) =>
  (input: string) =>
    Schema.decodeUnknownOption(Schema.fromJsonString(schema))(input);

export const endingOfReply = (
  reply: ModelReply,
  behavior: BehaviorConfig
): JobTurnEnding => {
  const [ended] = reply.endedWith;
  if (ended?.name === finishJobToolName) {
    return Option.match(decodeJsonWith(FinishJobInput)(ended.input), {
      onNone: () => ({ _tag: "Failed", reason: noEndingToolReason }),
      onSome: ({ result }) => ({ _tag: "Finish", result }),
    });
  }
  if (ended?.name === keepWorkingToolName) {
    return Option.match(
      decodeJsonWith(KeepWorkingInputOf(behavior.jobNotepadMaxCharacters))(
        ended.input
      ),
      {
        onNone: () => ({ _tag: "Failed", reason: noEndingToolReason }),
        onSome: ({ notepad }) => ({ _tag: "Continue", notepad }),
      }
    );
  }
  if (ended?.name === waitUntilToolName) {
    return Option.match(
      decodeJsonWith(WaitUntilInputOf(behavior.jobNotepadMaxCharacters))(
        ended.input
      ),
      {
        onNone: () => ({ _tag: "Failed", reason: noEndingToolReason }),
        onSome: (wait) => ({ _tag: "Wait", ...wait }),
      }
    );
  }
  return { _tag: "Failed", reason: noEndingToolReason };
};

const newWaitOf = Effect.fnUntraced(function* newWaitOf(
  { until, watchId }: WaitUntilInput,
  { behavior, steeringRead }: JobTurnCommit
) {
  const timeZone = yield* ownerTimeZone(behavior);
  return Option.flatMap(timeZone, (zone) =>
    instantOfLocalDueTime(until, zone)
  ).pipe(
    Option.map((instant): NewWait => ({
      until: DateTime.formatIso(instant),
      triggerId: watchId,
      steeringRead,
    }))
  );
});

export const jobCardsText =
  "Before I go on with the work that you asked for, these changes wait for your tap:";

export const jobPartCardsText =
  'To go on with the work that you asked for, I want to search the web with details that can be private. A line "Search the web" shows exactly the text that goes out, and only after your tap:';

const cardsTextOf = Effect.fnUntraced(function* cardsTextOf({
  job,
  stepNumber,
}: JobTurnCommit) {
  const calls = yield* callsOfJobStep(job.jobId, stepNumber);
  return calls.some(({ startsPart }) => startsPart)
    ? jobPartCardsText
    : jobCardsText;
});

const draftsAtTheEnd = Effect.fnUntraced(function* draftsAtTheEnd({
  job,
  stepNumber,
  eventId,
  drafts,
}: JobTurnCommit) {
  yield* withdrawPartCardsOf(eventId, {
    jobId: job.jobId,
    stepsDone: stepNumber - 1,
  });
  const kept = new Set(
    (yield* (yield* PendingApprovals).forTurn(eventId)).map(
      ({ pendingApprovalId }) => pendingApprovalId
    )
  );
  return drafts.filter(({ pendingApprovalId }) => kept.has(pendingApprovalId));
});

const joinedDraftsOf = Effect.fnUntraced(function* joinedDraftsOf(
  turn: JobTurnCommit,
  ending: JobTurnEnding
) {
  const pendingApprovals = yield* PendingApprovals;
  const drafts =
    ending._tag === "Finish" ? yield* draftsAtTheEnd(turn) : turn.drafts;
  yield* markDraftsFromFileText(turn.trust, drafts);
  return drafts.length > 1
    ? yield* pendingApprovals.joinDrafts(turn.eventId, drafts)
    : drafts;
});

const resultTextOf = Effect.fnUntraced(function* resultTextOf(
  turn: JobTurnCommit,
  result: string
) {
  const expired = expiredCallsText(
    yield* callsOfJob(turn.job.jobId, turn.stepNumber - 1)
  );
  return expired === undefined ? result : `${result}\n\n${expired}`;
});

export const committedEnd = Effect.fnUntraced(function* committedEnd(
  turn: JobTurnCommit,
  ending: JobTurnEnding
) {
  const jobs = yield* BackgroundJobs;
  const { jobId } = turn.job;
  if (ending._tag === "Failed") {
    return { _tag: "Failed", reason: ending.reason } satisfies JobTurnEnd;
  }
  const wait =
    ending._tag === "Wait"
      ? yield* newWaitOf(ending, turn)
      : Option.none<NewWait>();
  if (ending._tag === "Wait" && Option.isNone(wait)) {
    return { _tag: "Failed", reason: noTimeZoneRefusal } satisfies JobTurnEnd;
  }
  const hasCards = (yield* joinedDraftsOf(turn, ending)).length > 0;
  const cards = hasCards ? { approvalsEventId: turn.eventId } : {};
  const committed =
    ending._tag === "Finish"
      ? yield* jobs.recordFinished(jobId, turn.stepNumber, {
          kind: "result",
          text: yield* resultTextOf(turn, ending.result),
          ...cards,
        })
      : yield* jobs.recordContinued(jobId, turn.stepNumber, {
          notepad: ending.notepad,
          cards: hasCards
            ? { kind: "cards", text: yield* cardsTextOf(turn), ...cards }
            : undefined,
          wait: Option.getOrUndefined(wait),
        });
  if (committed && (hasCards || ending._tag !== "Continue")) {
    turn.onMessageWaits();
  }
  if (committed && ending._tag === "Wait") {
    return { _tag: "JobWaits" } satisfies JobTurnEnd;
  }
  if (committed && ending._tag === "Continue") {
    return {
      _tag: (yield* waitsAfterStep(jobId, turn.stepNumber))
        ? "WaitsForOwner"
        : "Continued",
    } satisfies JobTurnEnd;
  }
  if (committed) {
    return { _tag: "Finished" } satisfies JobTurnEnd;
  }
  const status = Option.map(yield* jobs.byId(jobId), (job) => job.status);
  if (Option.contains(status, "running")) {
    return { _tag: "Continued" } satisfies JobTurnEnd;
  }
  if (Option.contains(status, "stopped")) {
    yield* (yield* PendingApprovals).dropDrafts(turn.eventId);
  }
  return { _tag: "Ended" } satisfies JobTurnEnd;
});
