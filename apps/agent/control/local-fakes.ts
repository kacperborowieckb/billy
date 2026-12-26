import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

import { Effect, Schema } from "effect";

import {
  anthropicApiUrlOn,
  fakeAnthropicApi,
  isAnthropicApiMessage,
} from "./fake-anthropic-api.ts";
import {
  AnthropicMessagesBodySchema,
  anthropicMessageOf,
  chatCompletionOfMessages,
  toolReferenceProblemOf,
} from "./fake-anthropic-messages.ts";
import { fakeAssistantMessage } from "./fake-assistant-message.ts";
import { fakeBackgroundJobMessage } from "./fake-background-job.ts";
import { fakeBoundedReadAnswer } from "./fake-bounded-read.ts";
import {
  fakeBrowserTaskMessage,
  pauseAtBrowserStep,
} from "./fake-browser-task.ts";
import { fakeChatActions, isSendChatAction } from "./fake-chat-actions.ts";
import { fakeCompactionMessage } from "./fake-compaction.ts";
import {
  ChatCompletionBodySchema,
  lastOwnerText,
  instructionsAndContextOf,
  toolResultOf,
} from "./fake-completion.ts";
import { fakeExtractionMessage } from "./fake-extraction.ts";
import { isFailingGoalJob } from "./fake-goal-job.ts";
import { readBody, sendJson } from "./fake-http.ts";
import { fakePartMessage } from "./fake-job-part.ts";
import { fakeJudgeMessage } from "./fake-judge.ts";
import { toolCallNamesOf } from "./fake-model-call.ts";
import type {
  FakeModelCall,
  FakeModelMessage,
  FakeModelPurpose,
} from "./fake-model-call.ts";
import { purposeOf } from "./fake-model-purpose.ts";
import { fakeUsageOf } from "./fake-model-usage.ts";
import type { LocalFakesOptions } from "./fake-model-usage.ts";
import { fakeReactions, isSetMessageReaction } from "./fake-reaction.ts";
import { isUnavailableReminderCheck } from "./fake-reminder-check.ts";
import { fakeReviewOf } from "./fake-reviewer.ts";
import type { FakeReview } from "./fake-reviewer.ts";
import { asksForQueuedLogValues, withQueuedLogValues } from "./fake-routine.ts";
import { silentWorkAnswerOf } from "./fake-silent-work-answer.ts";
import { fakeStyleWriterMessage } from "./fake-style-writer.ts";
import { answerGetMe } from "./fake-telegram-bot.ts";
import { fakeTelegramButtons } from "./fake-telegram-buttons.ts";
import { fakeTelegramFiles } from "./fake-telegram-files.ts";
import { fakeTelegramMessages } from "./fake-telegram-messages.ts";
import { fakeNotionFollowUp } from "./mcp-flow/fake-notion-model.ts";
import {
  modelRequestOfAnthropic,
  modelRequestOfChatCompletion,
} from "./model-request.ts";
import type { ModelRequest } from "./model-request.ts";

export type { FakeModelCall } from "./fake-model-call.ts";

export { fakeReplyPrefix } from "./fake-echo.ts";
export type { FakeTelegramMessage } from "./fake-telegram-messages.ts";

export interface FakeFileReads {
  readonly extractions: number;
  readonly transcriptions: number;
}

const TranscriptionBodySchema = Schema.Struct({ audio: Schema.String });

type Completion = typeof ChatCompletionBodySchema.Type;

const headerValue = (request: IncomingMessage, name: string) => {
  const value = request.headers[name];
  return typeof value === "string" ? value : undefined;
};

const sendMessagePath = /^\/telegram\/bot[^/]+\/sendMessage$/u;
const chatCompletionsPath = "/ai-gateway/chat/completions";
const messagesPath = "/ai-gateway/messages";
const transcriptionPath = "/workers-ai/transcription";
const unavailableModelPrefix = "model unavailable: ";

const unavailableModelMessage =
  "The fake model is unavailable for this message";

const sendUnavailable = (response: ServerResponse) =>
  sendJson(response, 429, {
    error: { message: unavailableModelMessage },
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
  const {
    anthropicApiKey,
    judgeVerdicts = [],
    reviewAnswers = [],
    logValues = [],
    summaryTokens,
  } = options;
  const chatActions = fakeChatActions();
  const telegram = yield* fakeTelegramMessages(() => chatActions.list().length);
  const reactions = fakeReactions();
  const modelCalls: FakeModelCall[] = [];
  const modelRequestOwnerTexts: string[] = [];
  let newestAgentModelRequest: ModelRequest | undefined;
  const pendingJudgeVerdicts = [...judgeVerdicts];
  const pendingReviewAnswers = [...reviewAnswers];
  const pendingLogValues = [...logValues];
  const reviews: FakeReview[] = [];
  const buttons = yield* fakeTelegramButtons();
  const telegramFiles = fakeTelegramFiles();
  let transcriptions = 0;
  const anthropicApi = fakeAnthropicApi(anthropicApiKey);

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

  const answerReview = (messages: Completion["messages"]) => {
    const { review, message } = fakeReviewOf(
      messages,
      pendingReviewAnswers.shift()
    );
    reviews.push(review);
    return message;
  };

  const ownerTextWithLogValues = (
    ownerText: string,
    toolResult: string | undefined
  ) => {
    const values =
      toolResult === undefined && asksForQueuedLogValues(ownerText)
        ? pendingLogValues.shift()
        : undefined;
    return values === undefined
      ? ownerText
      : withQueuedLogValues(ownerText, values);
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
    const silentWorkAnswer = silentWorkAnswerOf(purpose, messages);
    if (silentWorkAnswer !== undefined) {
      return silentWorkAnswer;
    }
    if (purpose === "judge") {
      return fakeJudgeMessage(pendingJudgeVerdicts.shift() ?? "pass");
    }
    if (purpose === "compaction") {
      return fakeCompactionMessage(messages, summaryTokens);
    }
    return (
      fakeBrowserTaskMessage(messages) ??
      fakePartMessage(messages) ??
      fakeBackgroundJobMessage(messages) ??
      fakeNotionFollowUp(messages) ??
      fakeBoundedReadAnswer(messages) ??
      fakeAssistantMessage(
        ownerTextWithLogValues(lastOwnerText(messages), toolResultOf(messages)),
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
    if (
      ownerText.startsWith(unavailableModelPrefix) ||
      isUnavailableReminderCheck(completion.messages) ||
      isFailingGoalJob(completion.messages)
    ) {
      return;
    }
    const purpose = purposeOf(completion);
    const message = answerOf(completion, purpose, body);
    const usage = fakeUsageOf(purpose, options, completion.messages);
    modelCalls.push({
      api: isAnthropicApiMessage(request) ? "Anthropic API" : "AI Gateway",
      anthropicVersion: headerValue(request, "anthropic-version"),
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
      anthropicApi.sendError(response, "invalid_request_error", problem);
      return;
    }
    const completion = chatCompletionOfMessages(messagesBody);
    const answer = modelAnswerOf(request, completion, {
      modelRequest: modelRequestOfAnthropic(body),
      body,
    });
    if (answer === undefined) {
      anthropicApi.sendError(
        response,
        "rate_limit_error",
        unavailableModelMessage
      );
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
      if (await telegram.answerPhoto(request, response)) {
        return;
      }
      const body = await readBody(request);
      await pauseAtBrowserStep(body);
      if (sendMessagePath.test(request.url ?? "")) {
        telegram.answerMessage(body, response);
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
      if (anthropicApi.refuseWrongKey(request, response)) {
        return;
      }
      if (request.url === messagesPath || isAnthropicApiMessage(request)) {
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
    anthropicApiUrl: anthropicApiUrlOn(origin),
    transcriptionUrl: `${origin}${transcriptionPath}`,
    keepTelegramFile: telegramFiles.keep,
    fileReads,
    nextTelegramMessage: telegram.next,
    nextEdit: buttons.nextEdit,
    edits: buttons.edits,
    nextDocument: buttons.nextDocument,
    documents: buttons.documents,
    nextKeyboard: buttons.nextKeyboard,
    sentTelegramMessages: telegram.sent,
    chatActions: chatActions.list,
    reactions: reactions.list,
    modelCalls: () => [...modelCalls],
    modelRequestOwnerTexts: () => [...modelRequestOwnerTexts],
    newestAgentModelRequest: () => newestAgentModelRequest,
    reviews: () => [...reviews],
  };
});
