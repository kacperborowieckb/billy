import { Effect } from "effect";

import type { ReviewAnswer } from "../src/auto-review/reviewer.ts";
import type { DeliveryOfOwnerMessage } from "../src/edge/operator-contract.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { sampleTelegramUserId, sendAfterPress } from "./after-press.ts";
import {
  renderAnswerWithoutText,
  renderChatActions,
} from "./answer-without-text.ts";
import { approveNewestRequest } from "./approve-request.ts";
import type { ApproveRequest } from "./approve-request.ts";
import { fileReadLines } from "./attached-file.ts";
import {
  compactionCallsOf,
  compactionGroupsOf,
  waitForCompaction,
} from "./compaction-wait.ts";
import { setDailyCostLimit } from "./cost-limit.ts";
import { partitionByDelivery, settledDelivery } from "./delivery.ts";
import { startFakeMcpServer } from "./fake-mcp-http.ts";
import type { FakeModelCall } from "./fake-model-call.ts";
import type { FakeTelegramEdit } from "./fake-telegram-buttons.ts";
import { groupToSend, arrivedTelegramMessages } from "./group-to-send.ts";
import { historyLines } from "./history-lines.ts";
import { waitForLaterReply } from "./later-reply.ts";
import { startLocalFakes } from "./local-fakes.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { startLocalWorker, temporarySecrets } from "./local-worker.ts";
import { isLongChatMessage, withLongChatAt } from "./long-chat.ts";
import { messageGroups } from "./message-groups.ts";
import { renderModelRequest } from "./model-request.ts";
import type { ModelRequest } from "./model-request.ts";
import {
  startOperatorMetricSink,
  renderDataPoints,
} from "./operator-metric-points.ts";
import { addMcpConnection, addOwner, renderAddedOwner } from "./operator.ts";
import { ownerReportLines } from "./owner-report-lines.ts";
import { pairPhoneLinesWhen, pairPhoneVars } from "./pair-phone.ts";
import { ReplyMissing, replyPartsContain } from "./reply-missing.ts";
import { sendMessages } from "./send-messages.ts";
import { workerMainOf } from "./worker-main.ts";
import type { ReminderCheckMode } from "./worker-main.ts";

const aiGatewayCallLine = (call: FakeModelCall) =>
  `AI Gateway call: gateway ${call.gatewayId ?? "missing"}, metadata ${call.metadata ?? "missing"}, collect log payload ${call.collectLogPayload ?? "missing"}, skip cache ${call.skipCache ?? "missing"}, session affinity ${call.sessionAffinity ?? "missing"}`;

const replyTimeout = "30 seconds";

const editLine = ({ messageId, text, buttons }: FakeTelegramEdit) =>
  `Telegram editMessageText of message ${messageId} with ${buttons.length} buttons: "${text}"`;

const laterMcpCallLines = (
  waited: boolean,
  fakeMcp: { readonly calls: () => readonly string[] } | undefined
) =>
  waited && fakeMcp !== undefined
    ? [
        `Fake MCP server tool calls after the later messages: ${fakeMcp.calls().join(", ")}`,
      ]
    : [];

const laterReplyWhen = (
  waited: boolean,
  reply: Parameters<typeof waitForLaterReply>[0]
) =>
  waited
    ? waitForLaterReply(reply)
    : Effect.succeed({ replyParts: reply.replyParts, lines: [] });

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

const approvalLinesOf = ({
  approve,
  ...request
}: ApproveRequest & { readonly approve: boolean }) =>
  approve || request.choiceLabel !== undefined
    ? approveNewestRequest(request)
    : Effect.succeed<readonly string[]>([]);

const rewordToolsWhen = (
  reworded: boolean,
  fakeMcp: { readonly rewordTools: () => void } | undefined
) => {
  if (reworded) {
    fakeMcp?.rewordTools();
  }
};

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
  expireApprovals,
  reminderCheck,
  remoteBrowser = false,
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
}: {
  readonly messages: readonly string[];
  readonly contains: string | undefined;
  readonly waitForLaterMessage: boolean;
  readonly burst?: boolean;
  readonly mcp?: boolean;
  readonly mcpReworded?: boolean;
  readonly approve?: boolean;
  readonly choice?: string | undefined;
  readonly afterPress?: readonly string[];
  readonly pairPhone?: boolean;
  readonly pairPhonePage?: string | undefined;
  readonly expireApprovals?: boolean;
  readonly reminderCheck?: ReminderCheckMode | undefined;
  readonly remoteBrowser?: boolean;
  readonly costLimit?: string | undefined;
  readonly failures?: boolean;
  readonly traces?: boolean;
  readonly modelRequest?: boolean;
  readonly forward?: string | undefined;
  readonly forwardFirst?: boolean;
  readonly replyToPreviousReply?: boolean;
  readonly reviewAnswers?: readonly ReviewAnswer[];
  readonly logValues?: readonly string[];
  readonly inputTokens?: number | undefined;
  readonly historyTokens?: number | undefined;
  readonly historyTokensAfter?: number;
  readonly summaryTokens?: number | undefined;
  readonly metrics?: boolean;
}) =>
  Effect.gen(function* requestReplyEffect() {
    const fakes = yield* startLocalFakes({
      reviewAnswers,
      logValues,
      inputTokens,
      summaryTokens,
    });
    const metricSink = metrics ? yield* startOperatorMetricSink() : undefined;
    const fakeMcp = mcp ? yield* startFakeMcpServer() : undefined;
    const secrets = temporarySecrets();
    const url = yield* startLocalWorker({
      ...workerMainOf({ messages, afterPress, expireApprovals, reminderCheck }),
      ...(metricSink === undefined
        ? {}
        : { operatorMetricSinkUrl: metricSink.url }),
      vars: {
        TELEGRAM_API_URL: fakes.telegramApiUrl,
        AI_GATEWAY_URL: fakes.aiGatewayUrl,
        ...(fakeMcp === undefined ? {} : { MCP_TEST_SERVER_URL: fakeMcp.url }),
        ...pairPhoneVars(pairPhone),
      },
      secrets,
      transcriptionUrl: fakes.transcriptionUrl,
      remoteBrowser,
    });
    const lines: string[] = [
      `Local Worker: ${url.origin} (temporary storage, fake Telegram, fake model${remoteBrowser ? ", remote Browser Run" : ""})`,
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
    const approvalLines = approvalLinesOf({
      approve,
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
    const closingLines = Effect.gen(function* closingLinesEffect() {
      return [
        ...(yield* sendAfterPress({
          messages: afterPress,
          workerUrl: url,
          secrets,
          ownerId: owner.ownerId,
          fakes,
          fakeMcp,
        })),
        ...(yield* pairPhoneLinesWhen(pairPhone, {
          workerUrl: url,
          botToken: secrets.TELEGRAM_BOT_TOKEN,
          telegramUserId: sampleTelegramUserId,
          sentMessages: fakes.sentTelegramMessages,
          pagePath: pairPhonePage,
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
    const later = yield* laterReplyWhen(waitForLaterMessage, {
      nextMessage: fakes.nextTelegramMessage,
      unprompted,
      replyParts,
      contains,
    });
    ({ replyParts } = later);
    lines.push(
      ...later.lines,
      ...laterMcpCallLines(waitForLaterMessage, fakeMcp)
    );
    if (contains === undefined) {
      lines.push(
        ...(yield* approvalLines),
        ...fakes.modelCalls().map(aiGatewayCallLine),
        `Telegram sendMessage calls in total: ${fakes.sentTelegramMessages().length}`,
        `Telegram setMessageReaction calls in total: ${fakes.reactions().length}`,
        ...(yield* closingLines),
        ...modelRequestLines(modelRequest, fakes.newestAgentModelRequest)
      );
      return lines.join("\n");
    }
    lines.push(...fakes.modelCalls().map(aiGatewayCallLine));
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
