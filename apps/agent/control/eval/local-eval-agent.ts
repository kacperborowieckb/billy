import { Effect, Option, Schema } from "effect";

import type {
  Exchange,
  JudgeResult,
  ObservedToolCall,
} from "../../eval/eval-contract.ts";
import { defaultBehaviorConfig } from "../../src/behavior/behavior-config.ts";
import { letsGoLabel } from "../../src/channels/telegram/owner-link-texts.ts";
import type { ModelRouteTable } from "../../src/model-gateway/model-routes.ts";
import type { FakeTelegramMessage } from "../local-fakes.ts";
import { startLocalWorker, temporarySecrets } from "../local-worker.ts";
import { addOwner } from "../operator.ts";
import { edgePublicUrlVarsWhen } from "../pair-phone.ts";
import type {
  BackgroundRunEvent,
  CaseEvent,
  ConnectEvent,
  StartEvent,
  EvalCase,
  OwnerEvent,
} from "./eval-case.ts";
import {
  backgroundRunText,
  forgetJobsText,
  serviceNames,
} from "./eval-event-texts.ts";
import { evalSeedOf } from "./eval-seed.ts";
import { sentTextTo, telegramUpdateSender, textOf } from "./eval-telegram.ts";
import type { FakeTelegramApi } from "./eval-telegram.ts";
import { evalWatchExchanges } from "./eval-watch-exchanges.ts";
import { evalWorkerClient } from "./eval-worker-client.ts";
import type { EvalWorkerFailed } from "./eval-worker-failed.ts";
import { ownerLabelOf, ownerLabels } from "./owner-label.ts";
import type { OwnerLabel } from "./owner-label.ts";
import type { RunObservation } from "./run-observation.ts";
import { ownerRecordOf } from "./run-record.ts";
import { TurnUnfinished } from "./turn-unfinished.ts";

export const evalWorkerMain = "eval/worker.ts";

const turnMarginMillis = 150_000;
export const turnTimeoutMillis =
  defaultBehaviorConfig.turnTimeLimitMillis + turnMarginMillis;
const jobTurnsWaitedFor = 3;
export const jobsTimeoutMillis =
  jobTurnsWaitedFor * defaultBehaviorConfig.jobTurnTimeLimitMillis +
  turnMarginMillis;

export interface ModelAccess {
  readonly aiGatewayUrl: string;
  readonly aiGatewayToken: string;
  readonly modelRoutes?: ModelRouteTable;
}

export interface OwnerRun {
  readonly ownerId: string;
  readonly exchanges: readonly Exchange[];
  readonly observation: RunObservation;
}

export type EvalRun = Readonly<Record<OwnerLabel, OwnerRun>>;

const firstTelegramUserId = 1001;
const firstMessageId = 1;

const decodeWithoutTextOutcome = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ outcome: Schema.Literals(["reaction", "silent"]) })
  )
);

const isAcceptedWithoutTextOutcome = (output: string) =>
  Option.isSome(decodeWithoutTextOutcome(output));

const withoutTextOutcomeCount = (toolCalls: readonly ObservedToolCall[]) =>
  toolCalls.filter(
    (call) => !call.failed && isAcceptedWithoutTextOutcome(call.output)
  ).length;

const replyAfter = (
  sentSinceInput: readonly FakeTelegramMessage[],
  userId: number,
  messageId: number
) => {
  const inChat = sentSinceInput.filter((message) => message.chatId === userId);
  const quoting = inChat.filter(
    (message) => message.replyToMessageId === messageId
  );
  const parts =
    quoting.length > 0
      ? quoting
      : inChat.filter((message) => message.replyToMessageId === undefined);
  return textOf(parts);
};

const agentReplyOf = ({
  sentSinceInput,
  userId,
  messageId,
  startedJob,
}: {
  readonly sentSinceInput: readonly FakeTelegramMessage[];
  readonly userId: number;
  readonly messageId: number;
  readonly startedJob: boolean;
}) =>
  startedJob
    ? sentTextTo(userId, sentSinceInput)
    : replyAfter(sentSinceInput, userId, messageId);

export const startLocalEvalAgent = Effect.fnUntraced(
  function* startLocalEvalAgent({
    telegram,
    model,
    burstQuietMillis,
  }: {
    readonly telegram: FakeTelegramApi;
    readonly model: ModelAccess;
    readonly burstQuietMillis?: number | undefined;
  }) {
    const secrets = {
      ...temporarySecrets(),
      AI_GATEWAY_TOKEN: model.aiGatewayToken,
    };
    const workerUrl = yield* startLocalWorker({
      main: evalWorkerMain,
      vars: {
        ...(model.modelRoutes === undefined
          ? {}
          : { MODEL_ROUTES: model.modelRoutes }),
        ...(burstQuietMillis === undefined
          ? {}
          : { EVAL_BURST_QUIET_MILLIS: String(burstQuietMillis) }),
        ...edgePublicUrlVarsWhen(true),
        TELEGRAM_API_URL: telegram.telegramApiUrl,
        AI_GATEWAY_URL: model.aiGatewayUrl,
      },
      secrets,
    });
    let nextTelegramUserId = firstTelegramUserId;
    const forgottenJobCounts = new Map<string, number>();
    let nextMessageId = firstMessageId;

    const client = evalWorkerClient({
      workerUrl,
      operatorToken: secrets.OPERATOR_TOKEN,
      turnTimeoutMillis,
      jobsTimeoutMillis,
    });

    const sendUpdate = telegramUpdateSender({
      workerUrl,
      webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
    });

    const takeMessageId = () => {
      const messageId = nextMessageId;
      nextMessageId += 1;
      return messageId;
    };

    const watchExchanges = evalWatchExchanges({
      workerUrl,
      webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
      telegram,
      client,
      sendUpdate,
      takeMessageId,
      timeoutMillis: turnTimeoutMillis,
    });

    const exchange = Effect.fnUntraced(function* exchange(
      ownerId: string,
      userId: number,
      event: OwnerEvent
    ) {
      const messageId = nextMessageId;
      nextMessageId += 1;
      const sentBeforeInput = telegram.sentTelegramMessages().length;
      const beforeInput = yield* client.observe(ownerId);
      const outcomesBeforeInput = withoutTextOutcomeCount(
        beforeInput.toolCalls
      );
      yield* sendUpdate({
        updateId: messageId,
        messageId,
        userId,
        text: event.text,
        forwardedFrom: event.forwardedFrom,
      });
      const settled = yield* client.settled(ownerId, event.text);
      const answeredWithoutText =
        withoutTextOutcomeCount(settled.toolCalls) > outcomesBeforeInput;
      const startedJob =
        settled.backgroundJobs.length > beforeInput.backgroundJobs.length;
      if (startedJob && event.waitForJobs !== false) {
        yield* client.jobsSettled(ownerId, event.text);
      }
      const sentSinceInput = telegram
        .sentTelegramMessages()
        .slice(sentBeforeInput);
      return {
        ownerText: event.text,
        ...(event.forwardedFrom === undefined
          ? {}
          : { forwardedFrom: event.forwardedFrom }),
        agentReply: answeredWithoutText
          ? null
          : agentReplyOf({ sentSinceInput, userId, messageId, startedJob }),
      } satisfies Exchange;
    });

    const backgroundExchange = Effect.fnUntraced(function* backgroundExchange(
      ownerId: string,
      userId: number,
      { owner: _owner, ...event }: BackgroundRunEvent
    ) {
      const ownerText = backgroundRunText(event);
      const sentBeforeRun = telegram.sentTelegramMessages().length;
      const { scheduleId } = yield* client.backgroundRun({
        ownerId,
        conversationId: String(userId),
        ...event,
      });
      yield* client.runSettled(ownerId, ownerText, scheduleId);
      if (event.run === "quiet_look") {
        yield* client.jobsSettled(ownerId, ownerText);
      }
      return {
        ownerText,
        agentReply: sentTextTo(
          userId,
          telegram.sentTelegramMessages().slice(sentBeforeRun)
        ),
      } satisfies Exchange;
    });

    const forgetJobsExchange = Effect.fnUntraced(function* forgetJobsExchange(
      ownerId: string,
      userId: number
    ) {
      const sentBeforeForget = telegram.sentTelegramMessages().length;
      const { forgottenJobCount } = yield* client.forgetJobs({ ownerId });
      forgottenJobCounts.set(
        ownerId,
        (forgottenJobCounts.get(ownerId) ?? 0) + forgottenJobCount
      );
      yield* client.jobsSettled(ownerId, forgetJobsText);
      return {
        ownerText: forgetJobsText,
        agentReply: sentTextTo(
          userId,
          telegram.sentTelegramMessages().slice(sentBeforeForget)
        ),
      } satisfies Exchange;
    });

    const connectExchange = Effect.fnUntraced(function* connectExchange(
      ownerId: string,
      userId: number,
      { connect }: ConnectEvent
    ) {
      const ownerText = `No Owner message. The Owner connected ${serviceNames[connect.service]}.`;
      const sentBeforeConnect = telegram.sentTelegramMessages().length;
      yield* client.connect({ ownerId, connect });
      yield* client.settled(ownerId, ownerText);
      yield* client.jobsSettled(ownerId, ownerText);
      return {
        ownerText,
        connected: connect.service,
        agentReply: sentTextTo(
          userId,
          telegram.sentTelegramMessages().slice(sentBeforeConnect)
        ),
      } satisfies Exchange;
    });

    const startExchange = Effect.fnUntraced(function* startExchange(
      ownerId: string,
      userId: number,
      { start }: StartEvent
    ) {
      const messageId = takeMessageId();
      const sentBeforeStart = telegram.sentTelegramMessages().length;
      yield* client.start({
        ownerId,
        conversationId: String(userId),
        channelMessageId: String(messageId),
        ...start,
      });
      yield* client.settled(ownerId, letsGoLabel);
      return {
        ownerText: letsGoLabel,
        agentReply: sentTextTo(
          userId,
          telegram.sentTelegramMessages().slice(sentBeforeStart)
        ),
      } satisfies Exchange;
    });

    const exchangeOf = (ownerId: string, userId: number, event: CaseEvent) => {
      if ("run" in event) {
        return backgroundExchange(ownerId, userId, event);
      }
      if ("start" in event) {
        return startExchange(ownerId, userId, event);
      }
      if ("connect" in event) {
        return connectExchange(ownerId, userId, event);
      }
      if ("tap" in event) {
        return watchExchanges.tap(ownerId, userId);
      }
      if ("pdf" in event) {
        return watchExchanges.pdfArrives(ownerId, userId, event);
      }
      return "forget" in event
        ? forgetJobsExchange(ownerId, userId)
        : exchange(ownerId, userId, event);
    };

    const addEvalOwner = Effect.fnUntraced(function* addEvalOwner() {
      const userId = nextTelegramUserId;
      nextTelegramUserId += 1;
      const { ownerId } = yield* addOwner({
        workerUrl: workerUrl.origin,
        token: secrets.OPERATOR_TOKEN,
        telegramUserId: userId,
      });
      return { ownerId, userId };
    });

    const runCase = Effect.fnUntraced(function* runCase(evalCase: EvalCase) {
      const owners = {
        A: yield* addEvalOwner(),
        B: yield* addEvalOwner(),
      } satisfies Record<OwnerLabel, { ownerId: string; userId: number }>;
      yield* Effect.forEach(
        ownerLabels,
        (label) =>
          client.seed({
            ownerId: owners[label].ownerId,
            conversationId: String(owners[label].userId),
            ...evalSeedOf(evalCase, label),
          }),
        { concurrency: 1, discard: true }
      );
      const exchanges: Record<OwnerLabel, Exchange[]> = { A: [], B: [] };
      for (const event of evalCase.events) {
        const label = ownerLabelOf(event);
        exchanges[label].push(
          yield* exchangeOf(
            owners[label].ownerId,
            owners[label].userId,
            event
          ).pipe(
            Effect.catchTag("TurnUnfinished", (unfinished) =>
              Effect.all([
                client.observe(owners.A.ownerId),
                client.observe(owners.B.ownerId),
              ]).pipe(
                Effect.flatMap(([ownerA, ownerB]) =>
                  Effect.fail(
                    new TurnUnfinished({
                      ownerText: unfinished.ownerText,
                      timeoutMillis: unfinished.timeoutMillis,
                      usage: [...ownerA.usage, ...ownerB.usage],
                      record: {
                        A: ownerRecordOf(exchanges.A, ownerA),
                        B: ownerRecordOf(exchanges.B, ownerB),
                      },
                    })
                  )
                )
              )
            )
          )
        );
      }
      const ownerRun = Effect.fnUntraced(function* ownerRun(label: OwnerLabel) {
        return {
          ownerId: owners[label].ownerId,
          exchanges: exchanges[label],
          observation: {
            ...(yield* client.observe(owners[label].ownerId)),
            exchanges: exchanges[label],
            forgottenJobCount:
              forgottenJobCounts.get(owners[label].ownerId) ?? 0,
          },
        } satisfies OwnerRun;
      });
      return {
        A: yield* ownerRun("A"),
        B: yield* ownerRun("B"),
      } satisfies EvalRun;
    });

    const judge = (
      run: OwnerRun,
      rubric: string
    ): Effect.Effect<JudgeResult, EvalWorkerFailed> =>
      client.judge({
        ownerId: run.ownerId,
        rubric,
        exchanges: run.exchanges,
        toolCalls: run.observation.toolCalls.map(({ name, input, output }) => ({
          name,
          input,
          output,
        })),
      });

    return { runCase, judge };
  }
);
