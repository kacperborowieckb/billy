import { Effect, Option, Schema } from "effect";

import { markDraftsFromFileText } from "../approval/file-text-approvals.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { callsOfJob, expiredCallsText } from "./job-call-outcomes.ts";
import type { JobTurnEnd } from "./job-turn-target.ts";
import {
  FinishJobInput,
  finishJobToolName,
  KeepWorkingInputOf,
  keepWorkingToolName,
} from "./job-turn-tools.ts";

export interface JobTurnCommit {
  readonly job: BackgroundJob;
  readonly stepNumber: number;
  readonly eventId: string;
  readonly drafts: readonly DraftApproval[];
  readonly trust: TurnTrust;
  readonly onMessageWaits: () => void;
}

export const noEndingToolReason = `The step ended with no call of ${keepWorkingToolName} or ${finishJobToolName}`;

export type JobTurnEnding =
  | { readonly _tag: "Continue"; readonly notepad: string }
  | { readonly _tag: "Finish"; readonly result: string }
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
  return { _tag: "Failed", reason: noEndingToolReason };
};

export const jobCardsText =
  "Before I go on with the work that you asked for, these changes wait for your tap:";

const joinedDraftsOf = Effect.fnUntraced(function* joinedDraftsOf(
  turn: JobTurnCommit
) {
  const pendingApprovals = yield* PendingApprovals;
  yield* markDraftsFromFileText(turn.trust, turn.drafts);
  return turn.drafts.length > 1
    ? yield* pendingApprovals.joinDrafts(turn.eventId, turn.drafts)
    : turn.drafts;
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
  const hasCards = (yield* joinedDraftsOf(turn)).length > 0;
  const cards = hasCards ? { approvalsEventId: turn.eventId } : {};
  const committed =
    ending._tag === "Continue"
      ? yield* jobs.recordContinued(jobId, turn.stepNumber, {
          notepad: ending.notepad,
          cards: hasCards
            ? { kind: "cards", text: jobCardsText, ...cards }
            : undefined,
        })
      : yield* jobs.recordFinished(jobId, turn.stepNumber, {
          kind: "result",
          text: yield* resultTextOf(turn, ending.result),
          ...cards,
        });
  if (committed && (hasCards || ending._tag === "Finish")) {
    turn.onMessageWaits();
  }
  if (committed && ending._tag === "Continue") {
    return {
      _tag: hasCards ? "WaitsForOwner" : "Continued",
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
