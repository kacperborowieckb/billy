import { Effect } from "effect";

import type { DeliveryOfOwnerMessage } from "../src/edge/operator-contract.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { sendAfterPressOrReport } from "./after-press-report.ts";
import { sampleTelegramUserId, sayAfterPress } from "./after-press.ts";
import {
  renderAnswerWithoutText,
  renderChatActions,
} from "./answer-without-text.ts";
import { approveNewestRequestWhen } from "./approve-request.ts";
import { fileReadLines } from "./attached-file.ts";
import {
  compactionCallsOf,
  compactionGroupsOf,
  waitForCompaction,
} from "./compaction-wait.ts";
import { setDailyCostLimit } from "./cost-limit.ts";
import { partitionByDelivery, settledDelivery } from "./delivery.ts";
import { rewordToolsWhen, startFakeMcpServer } from "./fake-mcp-http.ts";
import type { FakeTelegramEdit } from "./fake-telegram-buttons.ts";
import { groupToSend, arrivedTelegramMessages } from "./group-to-send.ts";
import { historyLines } from "./history-lines.ts";
import { laterMcpCallLines, laterReplyWhen } from "./later-reply.ts";
import { watchNewestJobWhen } from "./live-view.ts";
import { startLocalFakes } from "./local-fakes.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { startInspectableWorker } from "./local-worker.ts";
import { isLongChatMessage, withLongChatAt } from "./long-chat.ts";
import { messageGroups } from "./message-groups.ts";
import { modelCallLine } from "./model-call-line.ts";
import { renderModelRequest } from "./model-request.ts";
import type { ModelRequest } from "./model-request.ts";
import { openPageLinesWhen } from "./open-page.ts";
import {
  startOperatorMetricSink,
  renderDataPoints,
} from "./operator-metric-points.ts";
import { addMcpConnection, addOwner, renderAddedOwner } from "./operator.ts";
import { ownerReportLines } from "./owner-report-lines.ts";
import { edgePublicUrlVarsWhen, pairPhoneLinesWhen } from "./pair-phone.ts";
import { documentBytesLine } from "./press-answer.ts";
import { requestInstanceOf } from "./real-model-instance.ts";
import { ReplyMissing, replyPartsContain } from "./reply-missing.ts";
import { startRequestChrome } from "./request-chrome.ts";
import type { RequestOptions } from "./request-options.ts";
import { sendMessages } from "./send-messages.ts";
import { printWorkerLogsAtEnd } from "./worker-logs.ts";
import { workerMainOf } from "./worker-main.ts";

const editLine = ({ messageId, text, buttons }: FakeTelegramEdit) =>
  `Telegram editMessageText of message ${messageId} with ${buttons.length} buttons: "${text}"`;

const linesWithoutText = Effect.fnUntraced(function* linesWithoutText({
  delivery,
  contains,
  notTakenAsReply,
  ...answer
}: Omit<Parameters<typeof renderAnswerWithoutText>[0], "outcome"> & {
  readonly delivery: DeliveryOfOwnerMessage;
  readonly contains: string | undefined;
  readonly notTakenAsReply: readonly string[];
}) {
  const lines = renderAnswerWithoutText({
    ...answer,
    outcome: delivery.outcome,
  });
  return lines === undefined
    ? yield* new ReplyMissing({ contains, reply: "", notTakenAsReply })
    : lines;
});

const modelRequestLines = (
  shown: boolean,
  newestAgentModelRequest: () => ModelRequest | undefined
) => (shown ? renderModelRequest(newestAgentModelRequest()) : []);

export const requestReply = ({
  messages,
  contains,
  waitForLaterMessage,
  burst = false,
  mcp = false,
  mcpReworded = false,
  approve = false,
  choice,
  afterPress = [],
  pairPhone = false,
  pairPhonePage,
  openPage = false,
  openPageOut,
  share = false,
  liveView,
  sayAboutPage,
  expireApprovals,
  reminderCheck,
  remoteBrowser = false,
  anthropicKey,
  chrome,
  siteSwitches,
  realModel,
  costLimit,
  failures = false,
  traces = false,
  modelRequest = false,
  forward,
  forwardFirst = false,
  replyToPreviousReply = false,
  reviewAnswers = [],
  logValues = [],
  inputTokens,
  historyTokens,
  historyTokensAfter = 0,
  summaryTokens,
  metrics = false,
  workerLogs = false,
}: RequestOptions) =>
  Effect.gen(function* requestReplyEffect() {
    const { secrets, modelVarsOf, modelName, replyTimeout, laterTimeout } =
      yield* requestInstanceOf(realModel, anthropicKey);
    const fakes = yield* startLocalFakes({
      anthropicApiKey: secrets.ANTHROPIC_API_KEY,
      reviewAnswers,
      logValues,
      inputTokens,
      summaryTokens,
    });
    const metricSink = metrics ? yield* startOperatorMetricSink() : undefined;
    const fakeMcp = mcp ? yield* startFakeMcpServer() : undefined;
    const requestChrome = yield* startRequestChrome(chrome, siteSwitches);
    const { harness, url } = yield* startInspectableWorker({
      ...workerMainOf({
        messages,
        afterPress,
        expireApprovals,
        reminderCheck,
      }),
      ...requestChrome.worker,
      ...(metricSink === undefined
        ? {}
        : { operatorMetricSinkUrl: metricSink.url }),
      vars: {
        TELEGRAM_API_URL: fakes.telegramApiUrl,
        ...modelVarsOf(fakes),
        ...requestChrome.vars,
        ...(fakeMcp === undefined ? {} : { MCP_TEST_SERVER_URL: fakeMcp.url }),
        ...edgePublicUrlVarsWhen(pairPhone, openPage, liveView),
      },
      secrets,
      transcriptionUrl: fakes.transcriptionUrl,
      remoteBrowser,
    });
    if (workerLogs) {
      yield* printWorkerLogsAtEnd(harness);
    }
    const lines: string[] = [
      `Local Worker: ${url.origin} (temporary storage, fake Telegram, ${modelName}${remoteBrowser ? ", remote Browser Run" : ""})`,
    ];

    const owner = yield* addOwner({
      workerUrl: url.origin,
      token: secrets.OPERATOR_TOKEN,
      telegramUserId: sampleTelegramUserId,
    });
    lines.push(renderAddedOwner(owner));
    if (fakeMcp !== undefined) {
      for (const catalogId of [testMcpCatalogId, secondTestMcpCatalogId]) {
        lines.push(
          yield* addMcpConnection({
            workerUrl: url.origin,
            token: secrets.OPERATOR_TOKEN,
            ownerId: owner.ownerId,
            catalogId,
          })
        );
      }
    }

    lines.push(
      ...(yield* setDailyCostLimit(costLimit, {
        workerUrl: url.origin,
        token: secrets.OPERATOR_TOKEN,
        ownerId: owner.ownerId,
      }))
    );

    rewordToolsWhen(mcpReworded, fakeMcp);

    const liveViewLines = yield* watchNewestJobWhen(
      liveView,
      fakes.sentTelegramMessages,
      {
        workerUrl: url.origin,
        botToken: secrets.TELEGRAM_BOT_TOKEN,
        telegramUserId: sampleTelegramUserId,
      }
    );
    let replyParts: readonly string[] = [];
    let previousReplyMessageId: number | undefined;
    const unprompted: FakeTelegramMessage[] = [];
    const groups = messageGroups({
      messages: withLongChatAt(messages, historyTokens, historyTokensAfter),
      burst,
      forward,
      forwardFirst,
    });
    const compactionGroups = compactionGroupsOf(
      historyTokens,
      groups.findIndex((group) =>
        group.some((sent) => isLongChatMessage(sent.text))
      )
    );
    for (const [groupIndex, unrepliedGroup] of groups.entries()) {
      const group = yield* groupToSend({
        group: unrepliedGroup,
        repliesToPreviousReply:
          replyToPreviousReply && groupIndex === groups.length - 1,
        previousReplyMessageId,
      });
      const compactionCallsBefore = compactionCallsOf(
        fakes.modelCalls()
      ).length;
      const chatActionsBefore = fakes.chatActions().length;
      const editsBefore = fakes.edits().length;
      const documentsBefore = fakes.documents().length;
      lines.push(
        ...(yield* sendMessages(
          {
            workerUrl: url,
            webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
            keepTelegramFile: fakes.keepTelegramFile,
          },
          group
        ))
      );
      const newest = group.at(-1);
      if (newest === undefined) {
        continue;
      }
      const message = newest.text;
      const delivery = yield* settledDelivery({
        workerUrl: url.origin,
        token: secrets.OPERATOR_TOKEN,
        ownerId: owner.ownerId,
        messageId: newest.messageId,
        timeout: replyTimeout,
      });
      if (compactionGroups.includes(groupIndex)) {
        lines.push(
          ...(yield* waitForCompaction(fakes.modelCalls, compactionCallsBefore))
        );
      }
      const selection = partitionByDelivery(
        yield* arrivedTelegramMessages(fakes.nextTelegramMessage),
        delivery.channelMessageIds
      );
      unprompted.push(...selection.unprompted);
      const [sent] = selection.delivered;
      if (sent === undefined) {
        const withoutText = yield* linesWithoutText({
          delivery,
          message,
          messageId: newest.messageId,
          reactions: fakes.reactions(),
          chatActions: fakes.chatActions().slice(chatActionsBefore),
          contains,
          notTakenAsReply: selection.unprompted.map((part) => part.text),
        });
        replyParts = [];
        lines.push(...withoutText);
        continue;
      }
      previousReplyMessageId = sent.messageId;
      const readLines = fileReadLines(messages, fakes.fileReads);
      replyParts = selection.delivered.map((part) => part.text);
      lines.push(
        renderChatActions(
          fakes.chatActions().slice(chatActionsBefore, sent.chatActionsBefore)
        ),
        `Telegram sendMessage to chat ${sent.chatId}, reply to message ${sent.replyToMessageId ?? "none"}: "${replyParts.join("")}"`,
        ...fakes.edits().slice(editsBefore).map(editLine),
        ...fakes.documents().slice(documentsBefore).map(documentBytesLine),
        ...readLines
      );
    }
    if (fakeMcp !== undefined) {
      lines.push(
        `Model tool calls: ${fakes
          .modelCalls()
          .flatMap((call) => call.toolCalls)
          .join(", ")}`,
        `Fake MCP server tool calls: ${fakeMcp.calls().join(", ")}`
      );
    }
    lines.push(
      ...historyLines(fakes.modelCalls(), [inputTokens, historyTokens]),
      ...(yield* ownerReportLines({
        failures,
        traces: false,
        workerUrl: url.origin,
        token: secrets.OPERATOR_TOKEN,
        ownerId: owner.ownerId,
      }))
    );
    for (const review of fakes.reviews()) {
      lines.push(`Auto-review of ${review.tool}: ${review.answer}`);
    }
    const approvalLines = approveNewestRequestWhen(approve, {
      choiceLabel: choice,
      workerUrl: url,
      webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
      telegramUserId: sampleTelegramUserId,
      sentMessages: fakes.sentTelegramMessages,
      mcpCalls: () => fakeMcp?.calls() ?? [],
      edits: fakes.edits,
      documents: fakes.documents,
      chatActions: fakes.chatActions,
    });
    const toWorker = {
      workerUrl: url,
      secrets,
      ownerId: owner.ownerId,
      fakes,
      fakeMcp,
      turnOnSiteSwitch: requestChrome.turnOn,
    };
    const later = yield* laterReplyWhen(waitForLaterMessage, {
      nextMessage: fakes.nextTelegramMessage,
      unprompted,
      sentMessages: fakes.sentTelegramMessages,
      replyParts,
      contains,
      timeout: laterTimeout,
    });
    const closingLines = Effect.gen(function* closingLinesEffect() {
      return [
        ...(yield* sendAfterPressOrReport({
          messages: afterPress,
          seenMessages: later.seenMessages,
          ...toWorker,
        })),
        ...(yield* liveViewLines),
        ...(yield* requestChrome.lines),
        ...(yield* pairPhoneLinesWhen(pairPhone, {
          workerUrl: url,
          botToken: secrets.TELEGRAM_BOT_TOKEN,
          telegramUserId: sampleTelegramUserId,
          sentMessages: fakes.sentTelegramMessages,
          pagePath: pairPhonePage,
        })),
        ...(yield* openPageLinesWhen(openPage, {
          workerUrl: url,
          botToken: secrets.TELEGRAM_BOT_TOKEN,
          telegramUserId: sampleTelegramUserId,
          sentMessages: fakes.sentTelegramMessages,
          modelCallCount: () => fakes.modelCalls().length,
          out: openPageOut,
          share,
          documentsInChat: fakes.documents,
          wordsAboutPage: {
            texts: sayAboutPage,
            say: sayAfterPress(afterPress.length, toWorker),
          },
        })),
        ...(yield* ownerReportLines({
          failures: false,
          traces,
          workerUrl: url.origin,
          token: secrets.OPERATOR_TOKEN,
          ownerId: owner.ownerId,
        })),
        ...(metricSink === undefined
          ? []
          : renderDataPoints(yield* metricSink.writtenPoints())),
      ];
    });
    ({ replyParts } = later);
    lines.push(
      ...later.lines,
      ...laterMcpCallLines(waitForLaterMessage, fakeMcp)
    );
    if (contains === undefined) {
      lines.push(
        ...(yield* approvalLines),
        ...fakes.modelCalls().map(modelCallLine),
        `Telegram sendMessage calls in total: ${fakes.sentTelegramMessages().length}`,
        `Telegram setMessageReaction calls in total: ${fakes.reactions().length}`,
        ...(yield* closingLines),
        ...modelRequestLines(modelRequest, fakes.newestAgentModelRequest)
      );
      return lines.join("\n");
    }
    lines.push(...fakes.modelCalls().map(modelCallLine));
    if (!replyPartsContain(replyParts, contains)) {
      return yield* new ReplyMissing({ contains, reply: replyParts.join("") });
    }
    lines.push(
      `Result: the reply contains "${contains}"`,
      ...(yield* approvalLines),
      ...(yield* closingLines),
      ...modelRequestLines(modelRequest, fakes.newestAgentModelRequest)
    );
    return lines.join("\n");
  }).pipe(Effect.scoped);
