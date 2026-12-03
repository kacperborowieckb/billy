import { Clock, Data, Effect, Option } from "effect";

import type { ReviewAnswer } from "../src/auto-review/reviewer.ts";
import type { DeliveryOfOwnerMessage } from "../src/edge/operator-contract.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import {
  renderAnswerWithoutText,
  renderChatActions,
} from "./answer-without-text.ts";
import { approveNewestRequest } from "./approve-request.ts";
import type { ApproveRequest } from "./approve-request.ts";
import { checkBurstSend } from "./burst-split.ts";
import { partitionByDelivery, settledDelivery } from "./delivery.ts";
import { readFailures, renderFailures } from "./failures.ts";
import { startFakeMcpServer } from "./fake-mcp-http.ts";
import type { FakeModelCall } from "./fake-model-call.ts";
import type { FakeTelegramEdit } from "./fake-telegram-buttons.ts";
import { startLocalFakes } from "./local-fakes.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { startLocalWorker, temporarySecrets } from "./local-worker.ts";
import { messageGroups } from "./message-groups.ts";
import type { NumberedMessage } from "./message-groups.ts";
import { renderModelRequest } from "./model-request.ts";
import type { ModelRequest } from "./model-request.ts";
import { NoReplyToReplyTo } from "./no-reply-to-reply-to.ts";
import { addMcpConnection, addOwner, renderAddedOwner } from "./operator.ts";
import { sendTelegramUpdate } from "./telegram-update.ts";

const aiGatewayCallLine = (call: FakeModelCall) =>
  `AI Gateway call: gateway ${call.gatewayId ?? "missing"}, metadata ${call.metadata ?? "missing"}, collect log payload ${call.collectLogPayload ?? "missing"}, skip cache ${call.skipCache ?? "missing"}, session affinity ${call.sessionAffinity ?? "missing"}`;

const sampleTelegramUserId = 424_242;

const workerMainOf = (expireApprovals: boolean | undefined) =>
  expireApprovals === true
    ? { main: "control/short-approval-expiry-worker.ts" }
    : {};
const replyTimeout = "30 seconds";
const arrivedMessageTimeout = "50 millis";
const laterMessageTimeout = "100 seconds";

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

const arrivedTelegramMessages = Effect.fnUntraced(
  function* arrivedTelegramMessages(take: Effect.Effect<FakeTelegramMessage>) {
    const arrived: FakeTelegramMessage[] = [];
    for (;;) {
      const next = yield* take.pipe(
        Effect.timeoutOption(arrivedMessageTimeout)
      );
      if (Option.isNone(next)) {
        return arrived;
      }
      arrived.push(next.value);
    }
  }
);

const previousReplyOrFail = (messageId: number | undefined) =>
  messageId === undefined
    ? Effect.fail(
        new NoReplyToReplyTo({
          message:
            "--reply-to-previous-reply needs a text reply to an earlier message. Send an earlier message with --message, without --burst, and let the agent answer it with text.",
        })
      )
    : Effect.succeed(messageId);

const groupToSend = Effect.fnUntraced(function* groupToSend({
  group,
  repliesToPreviousReply,
  previousReplyMessageId,
}: {
  readonly group: readonly NumberedMessage[];
  readonly repliesToPreviousReply: boolean;
  readonly previousReplyMessageId: number | undefined;
}) {
  return repliesToPreviousReply
    ? withReplyTo(group, yield* previousReplyOrFail(previousReplyMessageId))
    : group;
});

const withReplyTo = (
  group: readonly NumberedMessage[],
  repliesToMessageId: number
) =>
  group.map((sent, index) =>
    index === group.length - 1 ? { ...sent, repliesToMessageId } : sent
  );

const collapseWhitespace = (text: string) => text.replaceAll(/\s+/gu, " ");

const replyPartsContain = (parts: readonly string[], contains: string) => {
  const wanted = collapseWhitespace(contains);
  return [" ", ""].some((separator) =>
    collapseWhitespace(parts.join(separator)).includes(wanted)
  );
};

export class ReplyMissing extends Data.TaggedError("ReplyMissing")<{
  readonly contains: string | undefined;
  readonly reply: string;
  readonly notTakenAsReply?: readonly string[];
}> {
  override get message() {
    const problem =
      this.contains === undefined
        ? `The agent sent no reply. Reply: "${this.reply}"`
        : `The reply does not contain "${this.contains}". Reply: "${this.reply}"`;
    return this.notTakenAsReply === undefined ||
      this.notTakenAsReply.length === 0
      ? problem
      : `${problem}. Other messages that the tool did not take as the reply: ${this.notTakenAsReply.map((text) => `"${text}"`).join(", ")}`;
  }
}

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

const sendMessages = Effect.fnUntraced(function* sendMessages(
  workerUrl: URL,
  webhookSecret: string,
  messages: readonly NumberedMessage[]
) {
  const lines: string[] = [];
  const startedAt = yield* Clock.currentTimeMillis;
  for (const sent of messages) {
    const webhook = yield* sendTelegramUpdate({
      workerUrl,
      webhookSecret,
      update: {
        updateId: sent.updateId,
        messageId: sent.messageId,
        userId: sampleTelegramUserId,
        text: sent.text,
        forwardedFrom: sent.forwardedFrom,
        repliesToMessageId: sent.repliesToMessageId,
      },
    });
    lines.push(
      `Webhook answered ${webhook.status} for the message "${sent.text}"${
        sent.repliesToMessageId === undefined
          ? ""
          : `, a reply to message ${sent.repliesToMessageId}`
      }`
    );
  }
  yield* checkBurstSend({
    messageCount: messages.length,
    sendMillis: (yield* Clock.currentTimeMillis) - startedAt,
  });
  return lines;
});

const failedTurnLines = Effect.fnUntraced(function* failedTurnLines({
  shown,
  ...owner
}: {
  readonly shown: boolean;
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
}) {
  return shown
    ? [renderFailures(yield* readFailures({ ...owner, since: undefined }))]
    : [];
});

const modelRequestLines = (
  shown: boolean,
  newestAgentModelRequest: () => ModelRequest | undefined
) => (shown ? renderModelRequest(newestAgentModelRequest()) : []);

const approvalLinesOf = ({
  approve,
  ...request
}: ApproveRequest & { readonly approve: boolean }) =>
  approve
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
  expireApprovals,
  failures = false,
  modelRequest = false,
  forward,
  replyToPreviousReply = false,
  reviewAnswers = [],
}: {
  readonly messages: readonly string[];
  readonly contains: string | undefined;
  readonly waitForLaterMessage: boolean;
  readonly burst?: boolean;
  readonly mcp?: boolean;
  readonly mcpReworded?: boolean;
  readonly approve?: boolean;
  readonly expireApprovals?: boolean;
  readonly failures?: boolean;
  readonly modelRequest?: boolean;
  readonly forward?: string | undefined;
  readonly replyToPreviousReply?: boolean;
  readonly reviewAnswers?: readonly ReviewAnswer[];
}) =>
  Effect.gen(function* requestReplyEffect() {
    const fakes = yield* startLocalFakes({ reviewAnswers });
    const fakeMcp = mcp ? yield* startFakeMcpServer() : undefined;
    const secrets = temporarySecrets();
    const url = yield* startLocalWorker({
      ...workerMainOf(expireApprovals),
      vars: {
        TELEGRAM_API_URL: fakes.telegramApiUrl,
        AI_GATEWAY_URL: fakes.aiGatewayUrl,
        ...(fakeMcp === undefined ? {} : { MCP_TEST_SERVER_URL: fakeMcp.url }),
      },
      secrets,
    });
    const lines: string[] = [
      `Local Worker: ${url.origin} (temporary storage, fake Telegram, fake model)`,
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

    rewordToolsWhen(mcpReworded, fakeMcp);

    let replyParts: readonly string[] = [];
    let previousReplyMessageId: number | undefined;
    const unprompted: FakeTelegramMessage[] = [];
    const groups = messageGroups({ messages, burst, forward });
    for (const [groupIndex, unrepliedGroup] of groups.entries()) {
      const group = yield* groupToSend({
        group: unrepliedGroup,
        repliesToPreviousReply:
          replyToPreviousReply && groupIndex === groups.length - 1,
        previousReplyMessageId,
      });
      const chatActionsBefore = fakes.chatActions().length;
      const editsBefore = fakes.edits().length;
      lines.push(
        ...(yield* sendMessages(url, secrets.TELEGRAM_WEBHOOK_SECRET, group))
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
      replyParts = selection.delivered.map((part) => part.text);
      lines.push(
        renderChatActions(
          fakes.chatActions().slice(chatActionsBefore, sent.chatActionsBefore)
        ),
        `Telegram sendMessage to chat ${sent.chatId}, reply to message ${sent.replyToMessageId ?? "none"}: "${replyParts.join("")}"`,
        ...fakes.edits().slice(editsBefore).map(editLine)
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
      ...(yield* failedTurnLines({
        shown: failures,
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
      workerUrl: url,
      webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
      telegramUserId: sampleTelegramUserId,
      sentMessages: fakes.sentTelegramMessages,
      mcpCalls: () => fakeMcp?.calls() ?? [],
      edits: fakes.edits,
    });
    if (contains === undefined) {
      lines.push(...(yield* approvalLines));
      for (const call of fakes.modelCalls()) {
        lines.push(aiGatewayCallLine(call));
      }
      lines.push(
        ...modelRequestLines(modelRequest, fakes.newestAgentModelRequest),
        `Telegram sendMessage calls in total: ${fakes.sentTelegramMessages().length}`,
        `Telegram setMessageReaction calls in total: ${fakes.reactions().length}`
      );
      return lines.join("\n");
    }
    let waiting =
      waitForLaterMessage && !replyPartsContain(replyParts, contains);
    while (waiting) {
      const queued = Option.fromNullishOr(unprompted.shift());
      const later = Option.isSome(queued)
        ? queued
        : yield* fakes.nextTelegramMessage.pipe(
            Effect.timeoutOption(laterMessageTimeout)
          );
      if (Option.isNone(later)) {
        waiting = false;
      } else {
        replyParts = [later.value.text];
        lines.push(
          `Telegram sendMessage to chat ${later.value.chatId}, no message to reply to: "${later.value.text}"`
        );
        waiting = !replyPartsContain(replyParts, contains);
      }
    }
    lines.push(...laterMcpCallLines(waitForLaterMessage, fakeMcp));
    for (const call of fakes.modelCalls()) {
      lines.push(aiGatewayCallLine(call));
    }
    lines.push(
      ...modelRequestLines(modelRequest, fakes.newestAgentModelRequest)
    );
    if (!replyPartsContain(replyParts, contains)) {
      return yield* new ReplyMissing({ contains, reply: replyParts.join("") });
    }
    lines.push(
      `Result: the reply contains "${contains}"`,
      ...(yield* approvalLines)
    );
    return lines.join("\n");
  }).pipe(Effect.scoped);
