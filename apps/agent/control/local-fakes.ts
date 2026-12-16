import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

import { Effect, Queue, Schema } from "effect";

import type { ReviewAnswer } from "../src/auto-review/reviewer.ts";
import {
  AnthropicMessagesBodySchema,
  anthropicMessageOf,
  chatCompletionOfMessages,
  toolReferenceProblemOf,
} from "./fake-anthropic-messages.ts";
import { fakeAssistantMessage } from "./fake-assistant-message.ts";
import { fakeBackgroundJobMessage } from "./fake-background-job.ts";
import { fakeBoundedReadAnswer } from "./fake-bounded-read.ts";
import { fakeChatActions, isSendChatAction } from "./fake-chat-actions.ts";
import { fakeCompactionMessage } from "./fake-compaction.ts";
import {
  ChatCompletionBodySchema,
  lastOwnerText,
  instructionsAndContextOf,
  toolResultOf,
} from "./fake-completion.ts";
import { fakeExtractionMessage } from "./fake-extraction.ts";
import { fakeHabitReviewMessage } from "./fake-habit-review.ts";
import { readBody, sendJson } from "./fake-http.ts";
import { fakeJudgeMessage } from "./fake-judge.ts";
import type { FakeJudgeVerdict } from "./fake-judge.ts";
import { fakeMemoryReviewMessage } from "./fake-memory-review.ts";
import { toolCallNamesOf } from "./fake-model-call.ts";
import type {
  FakeModelCall,
  FakeModelMessage,
  FakeModelPurpose,
  FakeModelUsage,
} from "./fake-model-call.ts";
import { purposeOf } from "./fake-model-purpose.ts";
import { fakeOutcomeReviewMessage } from "./fake-outcome-review.ts";
import { fakeReactions, isSetMessageReaction } from "./fake-reaction.ts";
import { fakeReviewOf } from "./fake-reviewer.ts";
import type { FakeReview } from "./fake-reviewer.ts";
import { fakeStyleWriterMessage } from "./fake-style-writer.ts";
import { answerGetMe } from "./fake-telegram-bot.ts";
import {
  fakeTelegramButtons,
  ReplyMarkupSchema,
} from "./fake-telegram-buttons.ts";
import type { FakeTelegramButton } from "./fake-telegram-buttons.ts";
import { fakeTelegramFiles } from "./fake-telegram-files.ts";
import { fakeNotionFollowUp } from "./mcp-flow/fake-notion-model.ts";
import {
  modelRequestOfAnthropic,
  modelRequestOfChatCompletion,
} from "./model-request.ts";
import type { ModelRequest } from "./model-request.ts";

export type { FakeModelCall } from "./fake-model-call.ts";

export { fakeReplyPrefix } from "./fake-assistant-message.ts";

export interface FakeTelegramMessage {
  readonly messageId?: number;
  readonly buttons?: readonly FakeTelegramButton[];
  readonly chatId: number;
  readonly text: string;
  readonly replyToMessageId: number | undefined;
  readonly chatActionsBefore?: number;
}

export interface FakeFileReads {
  readonly extractions: number;
  readonly transcriptions: number;
}

const TranscriptionBodySchema = Schema.Struct({ audio: Schema.String });

type Completion = typeof ChatCompletionBodySchema.Type;

const SendMessageBodySchema = Schema.Struct({
  chat_id: Schema.Number,
  text: Schema.String,
  reply_parameters: Schema.optionalKey(
    Schema.Struct({ message_id: Schema.Number })
  ),
  reply_markup: Schema.optionalKey(ReplyMarkupSchema),
});

const headerValue = (request: IncomingMessage, name: string) => {
  const value = request.headers[name];
  return typeof value === "string" ? value : undefined;
};

const sendMessagePath = /^\/telegram\/bot[^/]+\/sendMessage$/u;
const chatCompletionsPath = "/ai-gateway/chat/completions";
const messagesPath = "/ai-gateway/messages";
const transcriptionPath = "/workers-ai/transcription";
const unavailableModelPrefix = "model unavailable: ";

const sendUnavailable = (response: ServerResponse) =>
  sendJson(response, 429, {
    error: { message: "The fake model is unavailable for this message" },
  });

export interface LocalFakesOptions {
  readonly judgeVerdicts?: readonly FakeJudgeVerdict[];
  readonly reviewAnswers?: readonly ReviewAnswer[];
  readonly inputTokens?: number | undefined;
  readonly summaryTokens?: number | undefined;
}

const defaultUsage: FakeModelUsage = { inputTokens: 20, outputTokens: 5 };

const usageOf = (
  purpose: FakeModelPurpose,
  { inputTokens, summaryTokens }: LocalFakesOptions
): FakeModelUsage => ({
  inputTokens:
    purpose === "turn"
      ? (inputTokens ?? defaultUsage.inputTokens)
      : defaultUsage.inputTokens,
  outputTokens:
    purpose === "compaction"
      ? (summaryTokens ?? defaultUsage.outputTokens)
      : defaultUsage.outputTokens,
});

const textOfContent = (content: unknown) =>
  typeof content === "string" ? content : JSON.stringify(content);

const modelMessagesOf = (
  messages: Completion["messages"]
): readonly FakeModelMessage[] =>
  messages.map(({ role, content }) => ({ role, text: textOfContent(content) }));

export const startLocalFakes = Effect.fnUntraced(function* startLocalFakes(
  options: LocalFakesOptions = {}
) {
  const { judgeVerdicts = [], reviewAnswers = [], summaryTokens } = options;
  const telegramMessages = yield* Queue.unbounded<FakeTelegramMessage>();
  const sentTelegramMessages: FakeTelegramMessage[] = [];
  const chatActions = fakeChatActions();
  const reactions = fakeReactions();
  const modelCalls: FakeModelCall[] = [];
  const modelRequestOwnerTexts: string[] = [];
  let newestAgentModelRequest: ModelRequest | undefined;
  const pendingJudgeVerdicts = [...judgeVerdicts];
  const pendingReviewAnswers = [...reviewAnswers];
  const reviews: FakeReview[] = [];
  const buttons = yield* fakeTelegramButtons();
  let nextMessageId = 1;
  const telegramFiles = fakeTelegramFiles();
  let transcriptions = 0;

  const answerTranscription = (body: unknown, response: ServerResponse) => {
    const { audio } = Schema.decodeUnknownSync(TranscriptionBodySchema)(body);
    transcriptions += 1;
    sendJson(response, 200, {
      text: Buffer.from(audio, "base64").toString("utf-8"),
    });
  };

  const fileReads = (): FakeFileReads => ({
    extractions: modelCalls.filter(({ purpose }) => purpose === "extraction")
      .length,
    transcriptions,
  });

  const answerSendMessage = (body: unknown, response: ServerResponse) => {
    const message = Schema.decodeUnknownSync(SendMessageBodySchema)(body);
    nextMessageId += 1;
    const sent = {
      messageId: nextMessageId,
      buttons: message.reply_markup?.inline_keyboard.flat() ?? [],
      chatId: message.chat_id,
      text: message.text,
      replyToMessageId: message.reply_parameters?.message_id,
      chatActionsBefore: chatActions.list().length,
    };
    sentTelegramMessages.push(sent);
    Queue.offerUnsafe(telegramMessages, sent);
    sendJson(response, 200, {
      ok: true,
      result: { message_id: nextMessageId },
    });
  };

  const answerReview = (messages: Completion["messages"]) => {
    const { review, message } = fakeReviewOf(
      messages,
      pendingReviewAnswers.shift()
    );
    reviews.push(review);
    return message;
  };

  const answerOf = (
    completion: Completion,
    purpose: FakeModelPurpose,
    body: unknown
  ) => {
    const { messages } = completion;
    if (purpose === "extraction") {
      return fakeExtractionMessage(body);
    }
    if (purpose === "review") {
      return answerReview(messages);
    }
    if (purpose === "style-writer") {
      return fakeStyleWriterMessage(messages);
    }
    if (purpose === "memory-review") {
      return fakeMemoryReviewMessage(messages);
    }
    if (purpose === "outcome-review") {
      return fakeOutcomeReviewMessage(messages);
    }
    if (purpose === "habit-review") {
      return fakeHabitReviewMessage(messages);
    }
    if (purpose === "judge") {
      return fakeJudgeMessage(pendingJudgeVerdicts.shift() ?? "pass");
    }
    if (purpose === "compaction") {
      return fakeCompactionMessage(messages, summaryTokens);
    }
    return (
      fakeBackgroundJobMessage(messages) ??
      fakeNotionFollowUp(messages) ??
      fakeBoundedReadAnswer(messages) ??
      fakeAssistantMessage(
        lastOwnerText(messages),
        toolResultOf(messages),
        instructionsAndContextOf(messages)
      )
    );
  };

  const recordAgentModelRequest = (
    completion: Completion,
    modelRequest: ModelRequest
  ) => {
    if (purposeOf(completion) === "turn") {
      newestAgentModelRequest = modelRequest;
    }
  };

  const modelAnswerOf = (
    request: IncomingMessage,
    completion: Completion,
    { modelRequest, body }: { modelRequest: ModelRequest; body: unknown }
  ) => {
    recordAgentModelRequest(completion, modelRequest);
    const ownerText = lastOwnerText(completion.messages);
    modelRequestOwnerTexts.push(ownerText);
    if (ownerText.startsWith(unavailableModelPrefix)) {
      return;
    }
    const purpose = purposeOf(completion);
    const message = answerOf(completion, purpose, body);
    const usage = usageOf(purpose, options);
    modelCalls.push({
      model: completion.model,
      gatewayId: headerValue(request, "cf-aig-gateway-id"),
      metadata: headerValue(request, "cf-aig-metadata"),
      collectLogPayload: headerValue(request, "cf-aig-collect-log-payload"),
      skipCache: headerValue(request, "cf-aig-skip-cache"),
      sessionAffinity: headerValue(request, "x-session-affinity"),
      lastUserMessage: ownerText,
      toolCalls: toolCallNamesOf(message),
      purpose,
      messages: modelMessagesOf(completion.messages),
      usage,
    });
    return { message, usage };
  };

  const answerChatCompletion = (
    request: IncomingMessage,
    body: unknown,
    response: ServerResponse
  ) => {
    const completion = Schema.decodeUnknownSync(ChatCompletionBodySchema)(body);
    const answer = modelAnswerOf(request, completion, {
      modelRequest: modelRequestOfChatCompletion(body),
      body,
    });
    if (answer === undefined) {
      sendUnavailable(response);
      return;
    }
    const { message, usage } = answer;
    sendJson(response, 200, {
      id: `fake-completion-${modelCalls.length}`,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: completion.model,
      choices: [
        {
          index: 0,
          message,
          finish_reason: message.content === null ? "tool_calls" : "stop",
        },
      ],
      usage: {
        prompt_tokens: usage.inputTokens,
        completion_tokens: usage.outputTokens,
        total_tokens: usage.inputTokens + usage.outputTokens,
      },
    });
  };

  const answerMessages = (
    request: IncomingMessage,
    body: unknown,
    response: ServerResponse
  ) => {
    const messagesBody = Schema.decodeUnknownSync(AnthropicMessagesBodySchema)(
      body
    );
    const problem = toolReferenceProblemOf(messagesBody);
    if (problem !== undefined) {
      sendJson(response, 400, {
        type: "error",
        error: { type: "invalid_request_error", message: problem },
      });
      return;
    }
    const completion = chatCompletionOfMessages(messagesBody);
    const answer = modelAnswerOf(request, completion, {
      modelRequest: modelRequestOfAnthropic(body),
      body,
    });
    if (answer === undefined) {
      sendUnavailable(response);
      return;
    }
    sendJson(
      response,
      200,
      anthropicMessageOf({
        id: `fake-message-${modelCalls.length}`,
        model: completion.model,
        message: answer.message,
        usage: answer.usage,
      })
    );
  };

  const server = createServer(async (request, response) => {
    try {
      if (
        telegramFiles.answer(request, response) ||
        answerGetMe(request, response)
      ) {
        return;
      }
      if (await buttons.answer(request, response)) {
        return;
      }
      const body = await readBody(request);
      if (sendMessagePath.test(request.url ?? "")) {
        answerSendMessage(body, response);
        return;
      }
      if (isSendChatAction(request.url)) {
        sendJson(response, 200, chatActions.record(body));
        return;
      }
      if (isSetMessageReaction(request.url)) {
        sendJson(response, 200, reactions.record(body));
        return;
      }
      if (request.url === chatCompletionsPath) {
        answerChatCompletion(request, body, response);
        return;
      }
      if (request.url === transcriptionPath) {
        answerTranscription(body, response);
        return;
      }
      if (request.url === messagesPath) {
        answerMessages(request, body, response);
        return;
      }
      sendJson(response, 404, { ok: false, description: "Not Found" });
    } catch (error) {
      sendJson(response, 400, { ok: false, description: String(error) });
    }
  });

  const port = yield* Effect.acquireRelease(
    Effect.promise(async () => {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (typeof address !== "object" || address === null) {
        throw new Error("The local fakes have no port");
      }
      return address.port;
    }),
    () =>
      Effect.promise(async () => {
        server.close();
        await once(server, "close");
      })
  );
  const origin = `http://127.0.0.1:${port}`;

  return {
    telegramApiUrl: `${origin}/telegram`,
    aiGatewayUrl: `${origin}/ai-gateway`,
    transcriptionUrl: `${origin}${transcriptionPath}`,
    keepTelegramFile: telegramFiles.keep,
    fileReads,
    nextTelegramMessage: Queue.take(telegramMessages),
    nextEdit: buttons.nextEdit,
    edits: buttons.edits,
    nextDocument: buttons.nextDocument,
    documents: buttons.documents,
    nextKeyboard: buttons.nextKeyboard,
    sentTelegramMessages: () => [...sentTelegramMessages],
    chatActions: chatActions.list,
    reactions: reactions.list,
    modelCalls: () => [...modelCalls],
    modelRequestOwnerTexts: () => [...modelRequestOwnerTexts],
    newestAgentModelRequest: () => newestAgentModelRequest,
    reviews: () => [...reviews],
  };
});
