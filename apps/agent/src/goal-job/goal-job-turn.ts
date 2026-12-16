import type { ModelMessage } from "ai";
import { Clock, Effect, Option } from "effect";

import { turnTrustGiven } from "../approval/turn-trust.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { BackgroundJob } from "../background-job/background-jobs.ts";
import {
  jobTurnEventIdOf,
  jobTurnEventIdPrefixOf,
} from "../background-job/job-turn-event-id.ts";
import { JobTurnTarget } from "../background-job/job-turn-target.ts";
import type {
  JobTurnEnd,
  JobTurnOpening,
  JobTurnRun,
  JobTurnStart,
} from "../background-job/job-turn-target.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { PendingToolCall } from "../model-gateway/model-step.ts";
import { toolDefinitionsOf } from "../model-gateway/tool-definitions.ts";
import { toolHostTargetOf } from "../model-gateway/tool-host-rpc.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { textForModel } from "../notes/recalled-note.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { agentToolServices } from "../personal-agent/agent-tool-services.ts";
import { reachedCostLimit } from "../personal-agent/owner-cost-limit-gate.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import {
  closeLastStep,
  sameOutputFor,
} from "../personal-agent/step-closing.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { GoalHelps } from "../quiet-look/goal-helps.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import { failGoalJob, finishGoalJob } from "./goal-job-end.ts";
import { goalJobEndingOf } from "./goal-job-ending.ts";
import {
  callFinishNote,
  goalJobInstructions,
  hiddenHelpNote,
  lastStepNote,
} from "./goal-job-instructions.ts";
import {
  decodeGoalJobMessages,
  encodeGoalJobMessages,
} from "./goal-job-messages.ts";
import {
  bytesLeftForRead,
  bytesLeftForSearch,
  modelBytesOf,
  outputTokensOfCall,
} from "./goal-job-money.ts";
import type { GoalJobMoney } from "./goal-job-money.ts";
import { goalJobReadResultOf, mostExpensiveReadUsd } from "./goal-job-reads.ts";
import { goalJobToolsForModel } from "./goal-job-tools.ts";
import { fewestBytesOfRead, finishGoalJobToolName } from "./goal-job-values.ts";
import type { GoalWork } from "./goal-work.ts";

interface OpenGoalJobTurn {
  readonly job: BackgroundJob;
  readonly goalPlanId: string;
  readonly work: GoalWork;
  readonly stepNumber: number;
  readonly eventId: string;
  readonly services: OwnerMessageToolServices;
  readonly earlier: readonly ModelMessage[];
  readonly trust: TurnTrust;
  readonly fixedBytes: number;
  readonly deadlineAtMillis: number;
  readonly moneyNow: Effect.Effect<GoalJobMoney>;
  readonly onMessageWaits: () => void;
}

interface StartedGoalJobTurn extends Omit<JobTurnStart, "jobId"> {
  readonly job: BackgroundJob;
}

const requestMessageOf = ({ request }: GoalWork): ModelMessage => ({
  role: "user",
  content: request,
});

const noteMessageOf = (notes: readonly string[]): readonly ModelMessage[] =>
  notes.length === 0 ? [] : [{ role: "user", content: notes.join("\n\n") }];

const endedIn = (turn: Pick<OpenGoalJobTurn, "onMessageWaits">): JobTurnEnd => {
  turn.onMessageWaits();
  return { _tag: "Ended" };
};

const usedTheWeb = (messages: readonly ModelMessage[]) =>
  messages.some(
    (message) =>
      message.role === "tool" &&
      message.content.some(
        (part) =>
          part.type === "tool-result" &&
          part.toolName !== finishGoalJobToolName &&
          part.output.type !== "error-text"
      )
  );

const pendingCallsOf = (run: JobTurnRun) =>
  run._tag === "Replied" ? run.reply.endedWith : [];

const stepsOf = (run: JobTurnRun) =>
  run._tag === "Replied" ? run.reply.steps : run.failure.steps;

const bytesLeftFor = (
  { moneyNow, services: { behavior } }: OpenGoalJobTurn,
  toolName: string,
  inputBytes: number
) =>
  moneyNow.pipe(
    Effect.map((money) => {
      const read = { inputBytes, readCostUsd: mostExpensiveReadUsd(behavior) };
      return toolName === searchWebToolName
        ? bytesLeftForSearch(money, {
            ...read,
            pageBytes: behavior.pageReadMaxCharacters,
          })
        : bytesLeftForRead(money, read);
    })
  );

const notesForNextStep = Effect.fnUntraced(function* notesForNextStep(
  turn: OpenGoalJobTurn,
  messages: readonly ModelMessage[],
  calledNoTool: boolean
) {
  const { work, trust, job } = turn;
  const firstReadDone =
    job.trust.trustLevel === "owner" && trust.current() === "untrusted";
  const mayReadAgain =
    (yield* bytesLeftFor(
      turn,
      readPageToolName,
      turn.fixedBytes + modelBytesOf(messages)
    )) >= fewestBytesOfRead;
  return [
    ...(calledNoTool ? [callFinishNote] : []),
    ...(firstReadDone && work.hiddenHelp.length > 0
      ? [
          textForModel({
            text: hiddenHelpNote(work.hiddenHelp),
            trustLevel: "untrusted",
          }),
        ]
      : []),
    ...(mayReadAgain ? [] : [lastStepNote]),
  ];
});

const endOfUncommitted = Effect.fnUntraced(function* endOfUncommitted(
  turn: OpenGoalJobTurn
) {
  return (yield* (yield* BackgroundJobs).isRunning(turn.job.jobId))
    ? ({ _tag: "Continued" } satisfies JobTurnEnd)
    : endedIn(turn);
});

const continueGoalJob = Effect.fnUntraced(function* continueGoalJob(
  turn: OpenGoalJobTurn,
  run: JobTurnRun,
  refusedFinish:
    | { readonly call: PendingToolCall; readonly reason: string }
    | undefined
) {
  const { job, stepNumber, eventId, services, trust, work, earlier } = turn;
  const pending = pendingCallsOf(run);
  let readBytes = modelBytesOf(stepsOf(run).flatMap((s) => s.responseMessages));
  const results = yield* Effect.forEach(pending, (call) =>
    call === refusedFinish?.call
      ? Effect.succeed(
          sameOutputFor([call], refusedFinish.reason, true).map((result) => ({
            ...result,
            failureIsToolError: true,
          }))
        )
      : goalJobReadResultOf(
          {
            services,
            eventId,
            stepNumber,
            trust,
            known: {
              privateWords: work.privateWords,
              knownText: [work.request, ...work.hiddenHelp].join("\n"),
            },
            deadlineAtMillis: turn.deadlineAtMillis,
            bytesLeftFor: (toolName) =>
              bytesLeftFor(
                turn,
                toolName,
                turn.fixedBytes + modelBytesOf(earlier) + readBytes
              ),
          },
          call
        ).pipe(
          Effect.tap(({ output }) =>
            Effect.sync(() => {
              readBytes += modelBytesOf(output);
            })
          ),
          Effect.map((result) => [result])
        )
  );
  const closed = closeLastStep(stepsOf(run), results.flat()).flatMap(
    ({ responseMessages }) => responseMessages
  );
  const messages = [...earlier, ...closed];
  const notes = yield* notesForNextStep(
    turn,
    messages,
    !closed.some(({ role }) => role === "tool")
  );
  const jobs = yield* BackgroundJobs;
  yield* jobs.raiseTrust(job.jobId, {
    trustLevel: trust.current(),
    sourceConnections: trust.sourceConnections(),
    gotUntrustedFileText: trust.gotUntrustedFileText(),
  });
  const continued = yield* jobs.recordContinued(job.jobId, stepNumber, {
    notepad: encodeGoalJobMessages([...messages, ...noteMessageOf(notes)]),
    cards: undefined,
  });
  return continued
    ? ({ _tag: "Continued" } satisfies JobTurnEnd)
    : yield* endOfUncommitted(turn);
});

const endGoalJob = Effect.fnUntraced(function* endGoalJob(
  turn: OpenGoalJobTurn,
  run: JobTurnRun
) {
  if (run._tag === "Failed" && run.failure.kind === "model_unavailable") {
    return {
      _tag: "Failed",
      reason: "The model of the goal job was not available",
    } satisfies JobTurnEnd;
  }
  if (!(yield* (yield* BackgroundJobs).isRunning(turn.job.jobId))) {
    return endedIn(turn);
  }
  const { job, goalPlanId, work, stepNumber, services, trust } = turn;
  const call = pendingCallsOf(run).find(
    ({ name }) => name === finishGoalJobToolName
  );
  if (call === undefined) {
    return yield* continueGoalJob(turn, run, undefined);
  }
  const ending = yield* goalJobEndingOf(services, {
    input: call.input,
    goalPlanId,
    lookEventId: job.startEventId,
    timeZone: work.timeZone,
    trust,
    usedTheWeb: usedTheWeb(turn.earlier),
  });
  if (ending._tag === "Refused") {
    return yield* continueGoalJob(turn, run, { call, reason: ending.reason });
  }
  const finished = yield* finishGoalJob({
    jobId: job.jobId,
    stepNumber,
    goalPlanId,
    help: ending._tag === "Help" ? ending.help : undefined,
  });
  if (!finished) {
    return yield* endOfUncommitted(turn);
  }
  turn.onMessageWaits();
  return { _tag: "Finished" } satisfies JobTurnEnd;
});

const finishGoalJobTurn = Effect.fnUntraced(function* finishGoalJobTurn(
  turn: OpenGoalJobTurn,
  run: JobTurnRun
) {
  const end = yield* endGoalJob(turn, run);
  yield* (yield* TurnProgress).forgetSettled([turn.eventId]);
  return end;
});

const failedQuietly = Effect.fnUntraced(function* failedQuietly({
  job,
  onMessageWaits,
}: StartedGoalJobTurn) {
  yield* failGoalJob(job.jobId);
  onMessageWaits();
  return { _tag: "Ended" } satisfies JobTurnOpening;
});

export const openGoalJobTurn = Effect.fnUntraced(function* openGoalJobTurn(
  start: StartedGoalJobTurn
) {
  const { job, stepNumber, behavior, onMessageWaits } = start;
  if (job.stepsDone >= stepNumber) {
    return { _tag: "Continued" } satisfies JobTurnOpening;
  }
  const work = Option.getOrUndefined(job.startContext)?.goalWork;
  const { goalPlanId } = job;
  if (
    work === undefined ||
    goalPlanId === null ||
    stepNumber > behavior.jobTurnMaxToolSteps ||
    (yield* reachedCostLimit(behavior)) !== undefined
  ) {
    return yield* failedQuietly(start);
  }
  const eventId = jobTurnEventIdOf(job.jobId, stepNumber);
  const ledger = yield* UsageLedger;
  const prices = (yield* ModelGateway).pricesOf("goal_job");
  const moneyNow = ledger
    .eventPrefixCostUsd(jobTurnEventIdPrefixOf(job.jobId), behavior)
    .pipe(
      Effect.orDie,
      Effect.map((spentUsd): GoalJobMoney => ({
        limitUsd: behavior.goalJobCostCapUsd,
        spentUsd,
        prices,
      }))
    );
  const services = { ...(yield* agentToolServices), behavior };
  const tools = goalJobToolsForModel(services, eventId);
  const requestMessage = requestMessageOf(work);
  const earlier = decodeGoalJobMessages(job.notepad);
  const fixedBytes = modelBytesOf([
    goalJobInstructions,
    yield* toolDefinitionsOf(tools),
    requestMessage,
  ]);
  const maxOutputTokens = outputTokensOfCall(
    yield* moneyNow,
    fixedBytes + modelBytesOf(earlier)
  );
  if (maxOutputTokens === undefined) {
    return yield* failedQuietly(start);
  }
  const messages = [requestMessage, ...earlier];
  const trust = turnTrustGiven(
    {
      trustLevel: job.trust.trustLevel,
      historyTrustLevel: job.trust.trustLevel,
      requestSourceConnections: job.trust.sourceConnections,
      inputs: messages,
      turnContext: "",
    },
    earlier
  );
  const deadlineAtMillis =
    (yield* Clock.currentTimeMillis) + behavior.jobTurnTimeLimitMillis;
  const turn: OpenGoalJobTurn = {
    job,
    goalPlanId,
    work,
    stepNumber,
    eventId,
    services,
    earlier,
    trust,
    fixedBytes,
    deadlineAtMillis,
    moneyNow,
    onMessageWaits,
  };
  const context = yield* Effect.context<
    AgentStorage | BackgroundJobs | GoalHelps | TurnProgress
  >();
  return {
    _tag: "Run",
    request: {
      task: "goal_job",
      system: goalJobInstructions,
      messages,
      stepLimit: 1,
      deadlineAtMillis,
      ...(Number.isFinite(maxOutputTokens) ? { maxOutputTokens } : {}),
    },
    toolHost: yield* toolHostTargetOf(
      inProcessToolHost({
        tools,
        turnGate: { trust, approvalMode: "Unavailable" },
        deadlineAtMillis,
      })
    ),
    turn: new JobTurnTarget(
      {
        recordUsage: (modelId, usage) =>
          ledger
            .record({ task: "goal_job", eventId }, modelId, usage)
            .pipe(Effect.orDie),
        finish: (run) =>
          finishGoalJobTurn(turn, run).pipe(
            Effect.orDie,
            Effect.provideContext(context)
          ),
      },
      Effect.runPromiseWith(context)
    ),
  } satisfies JobTurnOpening;
});
