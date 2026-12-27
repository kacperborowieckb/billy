import type { ModelMessage } from "ai";
import { DateTime, Effect, Option, Schema } from "effect";

import { markDraftsFromFileText } from "../approval/file-text-approvals.ts";
import { isFoundAmong, urlsInText } from "../approval/found-urls.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { formCardsText } from "../form-send/send-texts.ts";
import { decodeGoalJobAnswer } from "../goal-work/finish-goal-job-tool.ts";
import type { GoalJobAnswer } from "../goal-work/finish-goal-job-tool.ts";
import type { GoalTurn } from "../goal-work/goal-turn.ts";
import { keepGoalAnswer } from "../goal-work/keep-goal-answer.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { instantOfLocalDueTime } from "../time/local-due-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import {
  callsOfJob,
  callsOfJobStep,
  expiredCallsText,
} from "./job-call-outcomes.ts";
import {
  showWithdrawnCards,
  withdrawStepCardsOf,
} from "./job-cards-withdraw.ts";
import {
  isTextItem,
  itemsOfFinishedJob,
  pageItemsOf,
  writtenTextOf,
} from "./job-message-items.ts";
import type { JobMessage } from "./job-message-queue.ts";
import { waitsAfterStep } from "./job-owner-wait.ts";
import type { JobTurnEnd } from "./job-turn-target.ts";
import {
  FinishJobInput,
  finishJobToolName,
  KeepWorkingInputOf,
  keepWorkingToolName,
} from "./job-turn-tools.ts";
import type { FinishedJob } from "./job-turn-tools.ts";
import type { NewWait } from "./job-waits.ts";
import { pagesToSendOf } from "./pages-of-job.ts";
import { settledFormsAfterText } from "./text-beside-settled-form.ts";
import {
  noTimeZoneRefusal,
  WaitUntilInputOf,
  waitUntilToolName,
} from "./wait-until-tool.ts";
import type { WaitUntilInput } from "./wait-until-tool.ts";
import { withdrawFormCardsOf } from "./withdraw-form-cards.ts";

export interface JobTurnCommit {
  readonly job: BackgroundJob;
  readonly stepNumber: number;
  readonly eventId: string;
  readonly drafts: readonly DraftApproval[];
  readonly trust: TurnTrust;
  readonly wordsRead: readonly string[];
  readonly behavior: BehaviorConfig;
  readonly services: OwnerMessageToolServices;
  readonly goal: GoalTurn | undefined;
  readonly urlsOfJob: readonly string[];
  readonly messages: readonly ModelMessage[];
  readonly onMessageWaits: () => void;
}

export const noEndingToolReason = `The step ended with no call of ${keepWorkingToolName}, ${waitUntilToolName}, or ${finishJobToolName}`;

export type JobTurnEnding =
  | { readonly _tag: "Continue"; readonly notepad: string }
  | { readonly _tag: "Finish"; readonly finished: FinishedJob }
  | {
      readonly _tag: "FinishGoal";
      readonly goal: GoalTurn;
      readonly answer: GoalJobAnswer;
      readonly input: string;
    }
  | ({ readonly _tag: "Wait" } & WaitUntilInput)
  | { readonly _tag: "Failed"; readonly reason: string };

type KeptEnding = Exclude<JobTurnEnding, { readonly _tag: "Failed" }>;

const decodeJsonWith =
  <Value>(schema: Schema.Codec<Value, unknown>) =>
  (input: string) =>
    Schema.decodeUnknownOption(Schema.fromJsonString(schema))(input);

const finishOf = (
  input: string,
  goal: GoalTurn | undefined
): Option.Option<JobTurnEnding> =>
  goal === undefined
    ? Option.map(decodeJsonWith(FinishJobInput)(input), (finished) => ({
        _tag: "Finish",
        finished,
      }))
    : Option.map(decodeGoalJobAnswer(input), (answer) => ({
        _tag: "FinishGoal",
        goal,
        answer,
        input,
      }));

export const endingOfReply = (
  reply: ModelReply,
  { behavior, goal }: Pick<JobTurnCommit, "behavior" | "goal">
): JobTurnEnding => {
  const [ended] = reply.endedWith;
  if (ended?.name === finishJobToolName) {
    return Option.getOrElse(finishOf(ended.input, goal), () => ({
      _tag: "Failed",
      reason: noEndingToolReason,
    }));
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
  { behavior, wordsRead }: JobTurnCommit
) {
  const timeZone = yield* ownerTimeZone(behavior);
  return Option.flatMap(timeZone, (zone) =>
    instantOfLocalDueTime(until, zone)
  ).pipe(
    Option.map((instant): NewWait => ({
      until: DateTime.formatIso(instant),
      triggerId: watchId,
      steeringRead: wordsRead.length,
    }))
  );
});

export const jobCardsText =
  "Before I go on with the work that you asked for, these changes wait for your tap:";

export const jobPartCardsText =
  'To go on with the work that you asked for, I want to search the web with details that can be private. A line "Search the web" shows exactly the text that goes out, and only after your tap:';

export const goalPartCardsText =
  'For the work that I started for your goal, I want to search the web with details that can be private. A line "Search the web" shows exactly the text that goes out, and only after your tap:';

export const goalCardsText =
  "For the work that I started for your goal, these changes wait for your tap:";

const cardsTextOf = Effect.fnUntraced(function* cardsTextOf({
  job,
  stepNumber,
  goal,
}: JobTurnCommit) {
  const calls = yield* callsOfJobStep(job.jobId, stepNumber);
  if (calls.length > 0 && calls.every(({ sendsForm }) => sendsForm)) {
    return formCardsText;
  }
  if (calls.some(({ startsPart }) => startsPart)) {
    return goal === undefined ? jobPartCardsText : goalPartCardsText;
  }
  return goal === undefined ? jobCardsText : goalCardsText;
});

const isErrandWithNewWords = Effect.fnUntraced(function* isErrandWithNewWords({
  job: { jobId },
  wordsRead,
}: JobTurnCommit) {
  const { forms, steering } = yield* BackgroundJobs;
  return (
    (yield* forms.ofJob(jobId)).length > 0 &&
    (yield* steering.hasNewWords(jobId, wordsRead))
  );
});

const notepadBeforeNewWords = (
  { job: { notepad }, behavior: { jobNotepadMaxCharacters } }: JobTurnCommit,
  { result }: FinishedJob
) =>
  [
    `The last step wanted to end the job, but the Owner wrote again. Its result was not sent: ${typeof result === "string" ? result : JSON.stringify(result)}`,
    ...(notepad === null ? [] : [notepad]),
  ]
    .join("\n")
    .slice(0, jobNotepadMaxCharacters);

const endingAfterNewWords = Effect.fnUntraced(function* endingAfterNewWords(
  turn: JobTurnCommit,
  ending: KeptEnding
) {
  if (!(yield* isErrandWithNewWords(turn))) {
    return ending;
  }
  yield* withdrawFormCardsOf(turn.eventId, {
    jobId: turn.job.jobId,
    turnEventIds: [turn.eventId],
  });
  return ending._tag === "Finish"
    ? ({
        _tag: "Continue",
        notepad: notepadBeforeNewWords(turn, ending.finished),
      } satisfies KeptEnding)
    : ending;
});

const keptDraftsOf = Effect.fnUntraced(function* keptDraftsOf({
  eventId,
  drafts,
}: JobTurnCommit) {
  const kept = new Set(
    (yield* (yield* PendingApprovals).forTurn(eventId)).map(
      ({ pendingApprovalId }) => pendingApprovalId
    )
  );
  return drafts.filter(({ pendingApprovalId }) => kept.has(pendingApprovalId));
});

const joinedDraftsOf = Effect.fnUntraced(function* joinedDraftsOf(
  turn: JobTurnCommit
) {
  const pendingApprovals = yield* PendingApprovals;
  const drafts = yield* keptDraftsOf(turn);
  yield* markDraftsFromFileText(turn.trust, drafts);
  return drafts.length > 1
    ? yield* pendingApprovals.joinDrafts(turn.eventId, drafts)
    : drafts;
});

const expiredCallsOf = ({ job, stepNumber }: JobTurnCommit) =>
  callsOfJob(job.jobId, stepNumber - 1).pipe(Effect.map(expiredCallsText));

export const resultCardsText = "These changes wait for your tap:";

const resultMessageOf = Effect.fnUntraced(function* resultMessageOf(
  turn: JobTurnCommit,
  finished: FinishedJob,
  hasCards: boolean
) {
  const pageItems = pageItemsOf(yield* pagesToSendOf(turn.job.jobId));
  const made = yield* (yield* BackgroundJobs).madeForOwner(turn.job.jobId);
  const after =
    [yield* expiredCallsOf(turn), settledFormsAfterText(finished, made.forms)]
      .filter((text) => text !== undefined)
      .join("\n\n") || undefined;
  const items = itemsOfFinishedJob(finished, made, after);
  if (items.length + pageItems.length === 0 && !hasCards) {
    return;
  }
  return {
    kind: "result",
    text: writtenTextOf(finished, made, after),
    items:
      hasCards && !items.some(isTextItem)
        ? [...items, { text: resultCardsText }, ...pageItems]
        : [...items, ...pageItems],
    ...(hasCards ? { approvalsEventId: turn.eventId } : {}),
  } satisfies JobMessage;
});

const cardsMessageOf = Effect.fnUntraced(function* cardsMessageOf(
  turn: JobTurnCommit,
  hasCards: boolean
) {
  return hasCards
    ? ({
        kind: "cards",
        text: yield* cardsTextOf(turn),
        approvalsEventId: turn.eventId,
      } satisfies JobMessage)
    : undefined;
});

const foundUrlsIn = (
  text: string,
  { trust, urlsOfJob }: Pick<JobTurnCommit, "trust" | "urlsOfJob">
) => [
  ...new Set(
    urlsInText(text).filter(
      (url) => trust.isFoundUrl(url) || isFoundAmong(url, urlsOfJob)
    )
  ),
];

const recordEnding = Effect.fnUntraced(function* recordEnding(
  turn: JobTurnCommit,
  ending: KeptEnding,
  {
    wait,
    hasCards,
  }: {
    readonly wait: NewWait | undefined;
    readonly hasCards: boolean;
  }
) {
  const jobs = yield* BackgroundJobs;
  const { job, stepNumber } = turn;
  if (ending._tag === "Finish") {
    const message = yield* resultMessageOf(turn, ending.finished, hasCards);
    return yield* jobs.recordFinished(job.jobId, stepNumber, {
      ending: message === undefined ? "nothing_to_say" : "job_finished",
      text: message?.text ?? "",
      foundUrls: foundUrlsIn(message?.text ?? "", turn),
      message,
    });
  }
  const cards = yield* cardsMessageOf(turn, hasCards);
  if (ending._tag === "FinishGoal") {
    return yield* keepGoalAnswer({
      ...turn,
      goal: ending.goal,
      answer: ending.answer,
      input: ending.input,
      trustLevel: turn.trust.current(),
      expiredCalls: yield* expiredCallsOf(turn),
      cards,
    });
  }
  return yield* jobs.recordContinued(job.jobId, stepNumber, {
    notepad: ending.notepad,
    foundUrls: foundUrlsIn(ending.notepad, turn),
    cards,
    wait,
    wordsRead: turn.wordsRead,
  });
});

const commitEnding = Effect.fnUntraced(function* commitEnding(
  turn: JobTurnCommit,
  written: KeptEnding,
  wait: NewWait | undefined
) {
  const ending = yield* endingAfterNewWords(turn, written);
  const withdrawn =
    ending._tag === "Finish" || ending._tag === "FinishGoal"
      ? yield* withdrawStepCardsOf(turn.eventId, {
          jobId: turn.job.jobId,
          stepsDone: turn.stepNumber - 1,
        })
      : [];
  const hasCards = (yield* joinedDraftsOf(turn)).length > 0;
  const committed = yield* recordEnding(turn, ending, { wait, hasCards });
  return { ending, withdrawn, hasCards, committed };
});

export const committedEnd = Effect.fnUntraced(function* committedEnd(
  turn: JobTurnCommit,
  written: JobTurnEnding
) {
  const { database } = yield* AgentStorage;
  const jobs = yield* BackgroundJobs;
  const { jobId } = turn.job;
  if (written._tag === "Failed") {
    return { _tag: "Failed", reason: written.reason } satisfies JobTurnEnd;
  }
  const wait =
    written._tag === "Wait"
      ? yield* newWaitOf(written, turn)
      : Option.none<NewWait>();
  if (written._tag === "Wait" && Option.isNone(wait)) {
    return { _tag: "Failed", reason: noTimeZoneRefusal } satisfies JobTurnEnd;
  }
  const { ending, withdrawn, hasCards, committed } =
    yield* database.transaction(() =>
      commitEnding(turn, written, Option.getOrUndefined(wait))
    );
  yield* showWithdrawnCards(withdrawn);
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
