import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import type { BackgroundJob } from "../background-job/background-job-row.ts";
import type { JobMessage } from "../background-job/job-message-queue.ts";
import { hasLiveSubject } from "../background-job/job-subject-state.ts";
import { watchSuggestionOf } from "../goal-watch/watch-suggestion.ts";
import type { TrustLevel } from "../notes/note.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import type { NewGoalHelp } from "../quiet-look/goal-help.ts";
import type { GoalJobAnswer } from "./finish-goal-job-tool.ts";
import { helpOfAnswer } from "./goal-answer.ts";
import type { GoalTurn } from "./goal-turn.ts";
import { ownMessageOfJob, tellAfterLook } from "./own-message-of-job.ts";

export interface AnsweredGoalTurn {
  readonly job: BackgroundJob;
  readonly goal: GoalTurn;
  readonly stepNumber: number;
  readonly eventId: string;
  readonly services: OwnerMessageToolServices;
  readonly trustLevel: TrustLevel;
  readonly messages: readonly ModelMessage[];
  readonly answer: GoalJobAnswer;
  readonly input: string;
  readonly expiredCalls: string | undefined;
  readonly cards: JobMessage | undefined;
}

const withExpiredCalls = (
  help: NewGoalHelp,
  expiredCalls: string | undefined
): NewGoalHelp =>
  expiredCalls === undefined
    ? help
    : {
        ...help,
        result: [
          ...(help.result === undefined ? [] : [help.result]),
          expiredCalls,
        ].join("\n\n"),
      };

const recordIdsOf = (
  { backgroundJobs }: OwnerMessageToolServices,
  jobId: string
) =>
  backgroundJobs.byId(jobId).pipe(
    Effect.map(
      Option.match({
        onNone: (): readonly string[] => [],
        onSome: ({ recordIds }) => recordIds,
      })
    )
  );

const helpsOfTurn = Effect.fnUntraced(function* helpsOfTurn(
  turn: AnsweredGoalTurn
) {
  const {
    services,
    job,
    goal: { goalPlanId, work, offersWatch },
    eventId,
    trustLevel,
    messages,
    answer,
    input,
  } = turn;
  const source = {
    goalPlanId,
    lookEventId: job.startEventId,
    trustLevel,
    sourceIds: [
      ...new Set([goalPlanId, ...(yield* recordIdsOf(services, job.jobId))]),
    ],
  };
  const help = yield* helpOfAnswer(
    services,
    { ...source, kind: work.kind },
    answer
  );
  const suggestion = offersWatch
    ? yield* watchSuggestionOf(services, {
        ...source,
        input,
        eventId,
        messages,
      })
    : Option.none();
  const helps = [
    ...(help === undefined ? [] : [withExpiredCalls(help, turn.expiredCalls)]),
    ...Option.toArray(suggestion).map((suggested) => suggested.help),
  ];
  return {
    helps,
    trigger: Option.map(suggestion, ({ trigger }) => trigger),
    ownMessage: yield* ownMessageOfJob(services, helps),
  };
});

const textOfHelp = ({ text, result }: NewGoalHelp) =>
  result === undefined ? text : `${text}\n${result}`;

export const keepGoalAnswer = Effect.fnUntraced(function* keepGoalAnswer(
  turn: AnsweredGoalTurn
) {
  const { job, stepNumber, cards } = turn;
  const { backgroundJobs: jobs, goalHelps, triggers } = turn.services;
  const { database } = yield* AgentStorage;
  const { helps, trigger, ownMessage } = yield* helpsOfTurn(turn);
  const [firstHelp] = helps;
  return yield* database.transaction(() =>
    Effect.gen(function* keepGoalAnswerEffect() {
      const finished =
        (yield* hasLiveSubject(database, job)) &&
        (yield* jobs.recordFinished(job.jobId, stepNumber, {
          ...(firstHelp === undefined
            ? { ending: "nothing_to_say" }
            : { ending: "job_finished", text: textOfHelp(firstHelp) }),
          message: cards,
        }));
      if (!finished) {
        return false;
      }
      if (Option.isSome(trigger)) {
        yield* triggers.propose(trigger.value);
      }
      for (const help of helps) {
        const added = yield* goalHelps.add(help);
        if (Option.exists(ownMessage, (own) => own === help)) {
          yield* tellAfterLook(database, goalHelps, added);
        }
      }
      return true;
    })
  );
});
