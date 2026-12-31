import { MockLanguageModelV4 } from "ai/test";
import { Effect, Layer, Schema } from "effect";
import { onTestFinished } from "vitest";

import { createFakeMcpServer } from "../control/fake-mcp-server.ts";
import { ReviewRequestSchema } from "../src/auto-review/review-request.ts";
import type { ReviewRequest } from "../src/auto-review/review-request.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { FileBucket } from "../src/file/file-objects.ts";
import type { ForgetStep } from "../src/forget/forget-steps.ts";
import { GoalReviewRequestSchema } from "../src/goal-plan/goal-review-request.ts";
import type { GoalReviewRequest } from "../src/goal-plan/goal-review-request.ts";
import { attemptTimeoutMillis } from "../src/model-gateway/model-call-policy.ts";
import { goalHelpReviewMarker } from "../src/night-review/goal-help-review-marker.ts";
import { GoalHelpReviewRequestSchema } from "../src/night-review/goal-help-review-request.ts";
import { habitReviewMarker } from "../src/night-review/habit-review-marker.ts";
import { HabitReviewRequestSchema } from "../src/night-review/habit-review-request.ts";
import { MemoryReviewRequestSchema } from "../src/night-review/memory-review-request.ts";
import type { MemoryReviewRequest } from "../src/night-review/memory-review-request.ts";
import { OutcomeReviewRequestSchema } from "../src/night-review/outcome-review-request.ts";
import { bindingPageReader } from "../src/page-read/binding-page-reader.ts";
import {
  ownerContextLabel,
  runBlockLabel,
  textAfterContextBlock,
  turnContextLabel,
} from "../src/personal-agent/context-labels.ts";
import { burstMessageLabel } from "../src/personal-agent/event-message.ts";
import type { OutcomeLabel } from "../src/personal-agent/storage-values.ts";
import { ReminderCheckRequestSchema } from "../src/reminder-check/reminder-check-request.ts";
import type { ReminderCheckRequest } from "../src/reminder-check/reminder-check-request.ts";
import { StyleWriterRequestSchema } from "../src/style-writer/style-writer-request.ts";
import type { StyleWriterRequest } from "../src/style-writer/style-writer-request.ts";
import { frictionKinds } from "../src/tracing/friction-values.ts";
import { TraceRetentionDaysSchema } from "../src/tracing/trace-retention-days.ts";
import { WebSearchFailed } from "../src/web-search/web-search-failed.ts";
import { WebSearch } from "../src/web-search/web-search.ts";
import type {
  WebSearchEngine,
  WebSearchQuery,
  WebSearchResult,
} from "../src/web-search/web-search.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { resetPageLookModel } from "./fake-page-look-model.ts";
import { fakePagePictures } from "./fake-page-pictures.ts";

export const fakeTelegramApiUrl = "https://telegram.fake";

export const testTypingRepeatMillis = 100;

export const fakeTelegramMessageIdAt = (sentIndex: number) => 9001 + sentIndex;

export interface SentTelegramButton {
  readonly text: string;
  readonly callback_data: string;
  readonly login_url?: { readonly url: string };
  readonly web_app?: { readonly url: string };
}

export interface SentTelegramMessage {
  readonly url: string;
  readonly body: {
    readonly chat_id: number;
    readonly text: string;
    readonly parse_mode?: string;
    readonly reply_parameters?: { readonly message_id: number };
    readonly reply_markup?: {
      readonly inline_keyboard: readonly (readonly SentTelegramButton[])[];
      readonly force_reply?: boolean;
    };
  };
}

export interface TelegramReaction {
  readonly chatId: number;
  readonly messageId: number;
  readonly emoji: string;
  readonly chatActionsBefore: number;
}

export type TelegramAnswer =
  | "confirm"
  | "refuse"
  | "lose-confirmation"
  | "lose-first-reaction-confirmation";

export interface TelegramChatAction {
  readonly chatId: number;
  readonly action: string;
  readonly at: number;
}

export interface TelegramPressAnswer {
  readonly callback_query_id: string;
  readonly text?: string;
}

export type ChatActionAnswer = "confirm" | "refuse" | "hang";

export interface TelegramDocument {
  readonly chatId: number;
  readonly filename: string;
  readonly text: string;
  readonly bytes: Uint8Array;
}

export interface TelegramPhoto {
  readonly chatId: number;
  readonly caption: string | undefined;
  readonly mediaType: string;
  readonly byteSize: number;
  readonly buttons?: readonly SentTelegramButton[];
}

const fakeTelegramState = {
  photos: [] as TelegramPhoto[],
  albums: [] as TelegramPhoto[][],
  photosRefused: false,
  documents: [] as TelegramDocument[],
  documentsRefused: false,
  documentAnswersLost: false,
  sent: [] as SentTelegramMessage[],
  reactions: [] as TelegramReaction[],
  answer: "confirm" as TelegramAnswer,
  chatActions: [] as TelegramChatAction[],
  chatActionAnswer: "confirm" as ChatActionAnswer,
  chatActionsAtModelCalls: [] as number[],
  chatActionsAtSends: [] as number[],
  sendDelayMillis: 0,
  sendHold: Promise.resolve() as Promise<undefined>,
  refusedFromSend: Number.POSITIVE_INFINITY,
  edits: [] as SentTelegramMessage[],
  editHold: Promise.resolve() as Promise<undefined>,
  editsToRefuse: 0,
  pressAnswers: [] as TelegramPressAnswer[],
  pressAnswerHold: Promise.resolve() as Promise<undefined>,
};

const answerEdit = async (request: Request) => {
  fakeTelegramState.edits.push({
    url: request.url,
    body: await request.json(),
  });
  await fakeTelegramState.editHold;
  if (fakeTelegramState.editsToRefuse > 0) {
    fakeTelegramState.editsToRefuse -= 1;
    return Response.json(
      { ok: false, description: "Bad Request: please retry" },
      { status: 400 }
    );
  }
  return Response.json({ ok: true, result: true });
};

const answerDocument = async (request: Request) => {
  const form = await request.formData();
  const file = form.get("document");
  fakeTelegramState.documents.push({
    chatId: Number(form.get("chat_id")),
    filename: file instanceof File ? file.name : "",
    text: file instanceof File ? await file.text() : "",
    bytes: new Uint8Array(
      file instanceof File ? await file.arrayBuffer() : new ArrayBuffer()
    ),
  });
  if (fakeTelegramState.documentAnswersLost) {
    return new Response("<html>Bad gateway</html>", { status: 502 });
  }
  if (fakeTelegramState.documentsRefused) {
    return Response.json(
      { ok: false, description: "Bad Request: file refused" },
      { status: 400 }
    );
  }
  return Response.json({
    ok: true,
    result: { message_id: 8000 + fakeTelegramState.documents.length },
  });
};

const buttonsOf = (markup: string) =>
  (
    JSON.parse(markup) as {
      readonly inline_keyboard: readonly (readonly SentTelegramButton[])[];
    }
  ).inline_keyboard.flat();

const answerPhoto = async (request: Request) => {
  const form = await request.formData();
  const file = form.get("photo");
  const caption = form.get("caption");
  const markup = form.get("reply_markup");
  fakeTelegramState.photos.push({
    chatId: Number(form.get("chat_id")),
    caption: typeof caption === "string" ? caption : undefined,
    mediaType: file instanceof File ? file.type : "",
    byteSize: file instanceof File ? file.size : 0,
    ...(typeof markup === "string" ? { buttons: buttonsOf(markup) } : {}),
  });
  return fakeTelegramState.photosRefused
    ? Response.json(
        { ok: false, description: "Bad Request: IMAGE_PROCESS_FAILED" },
        { status: 400 }
      )
    : Response.json({
        ok: true,
        result: { message_id: 9000 + fakeTelegramState.photos.length },
      });
};

const answerAlbum = async (request: Request) => {
  const form = await request.formData();
  const media = JSON.parse(String(form.get("media"))) as readonly {
    readonly media: string;
    readonly caption?: string;
  }[];
  const album = media.map(({ media: source, caption }): TelegramPhoto => {
    const file = form.get(source.replace("attach://", ""));
    return {
      chatId: Number(form.get("chat_id")),
      caption,
      mediaType: file instanceof File ? file.type : "",
      byteSize: file instanceof File ? file.size : 0,
    };
  });
  const firstMessageId = 9001 + fakeTelegramState.photos.length;
  fakeTelegramState.photos.push(...album);
  if (fakeTelegramState.photosRefused) {
    return Response.json(
      { ok: false, description: "Bad Request: IMAGE_PROCESS_FAILED" },
      { status: 400 }
    );
  }
  fakeTelegramState.albums.push(album);
  return Response.json({
    ok: true,
    result: album.map((_, index) => ({ message_id: firstMessageId + index })),
  });
};

const answerPressAnswer = async (request: Request) => {
  fakeTelegramState.pressAnswers.push(
    await request.json<TelegramPressAnswer>()
  );
  await fakeTelegramState.pressAnswerHold;
  return Response.json({ ok: true, result: true });
};

const answerChatAction = async (request: Request) => {
  const recorded = { chatId: 0, action: "", at: Date.now() };
  fakeTelegramState.chatActions.push(recorded);
  const body = await request.json<{ chat_id: number; action: string }>();
  recorded.chatId = body.chat_id;
  recorded.action = body.action;
  if (fakeTelegramState.chatActionAnswer === "hang") {
    return Promise.withResolvers<Response>().promise;
  }
  if (fakeTelegramState.chatActionAnswer === "refuse") {
    return Response.json(
      { ok: false, description: "Forbidden: bot was blocked by the user" },
      { status: 403 }
    );
  }
  return Response.json({ ok: true, result: true });
};

const answerReaction = async (request: Request) => {
  const body = await request.json<{
    chat_id: number;
    message_id: number;
    reaction: readonly { readonly emoji: string }[];
  }>();
  fakeTelegramState.reactions.push({
    chatId: body.chat_id,
    messageId: body.message_id,
    emoji: body.reaction.map((reaction) => reaction.emoji).join(""),
    chatActionsBefore: fakeTelegramState.chatActions.length,
  });
  if (fakeTelegramState.sendDelayMillis > 0) {
    await Effect.runPromise(Effect.sleep(fakeTelegramState.sendDelayMillis));
  }
  if (
    fakeTelegramState.answer === "lose-confirmation" ||
    (fakeTelegramState.answer === "lose-first-reaction-confirmation" &&
      fakeTelegramState.reactions.length === 1)
  ) {
    throw new TypeError("The connection dropped before Telegram answered");
  }
  if (fakeTelegramState.answer === "refuse") {
    return Response.json(
      { ok: false, description: "Bad Request: REACTION_INVALID" },
      { status: 400 }
    );
  }
  return Response.json({ ok: true, result: true });
};

export const fakeTelegram = {
  refuseDocuments: () => {
    fakeTelegramState.documentsRefused = true;
  },
  loseDocumentAnswers: () => {
    fakeTelegramState.documentAnswersLost = true;
  },
  refusePhotos: () => {
    fakeTelegramState.photosRefused = true;
  },
  get albums(): readonly (readonly TelegramPhoto[])[] {
    return fakeTelegramState.albums;
  },
  get photos(): readonly TelegramPhoto[] {
    return fakeTelegramState.photos;
  },
  get documents(): readonly TelegramDocument[] {
    return fakeTelegramState.documents;
  },
  get sent(): readonly SentTelegramMessage[] {
    return fakeTelegramState.sent;
  },
  get reactions(): readonly TelegramReaction[] {
    return fakeTelegramState.reactions;
  },
  get chatActions(): readonly TelegramChatAction[] {
    return fakeTelegramState.chatActions;
  },
  get chatActionsAtModelCalls(): readonly number[] {
    return fakeTelegramState.chatActionsAtModelCalls;
  },
  get chatActionsAtSends(): readonly number[] {
    return fakeTelegramState.chatActionsAtSends;
  },
  get edits(): readonly SentTelegramMessage[] {
    return fakeTelegramState.edits;
  },
  get pressAnswers(): readonly TelegramPressAnswer[] {
    return fakeTelegramState.pressAnswers;
  },
  holdPressAnswers: () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    fakeTelegramState.pressAnswerHold = promise;
    return () => resolve(undefined);
  },
  refuseNextEdits: (count: number) => {
    fakeTelegramState.editsToRefuse = count;
  },
  holdEdits: () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    fakeTelegramState.editHold = promise;
    return () => resolve(undefined);
  },
  refuseFromSend: (count: number) => {
    fakeTelegramState.refusedFromSend = count;
  },
  answerWith: (answer: TelegramAnswer) => {
    fakeTelegramState.answer = answer;
  },
  delaySendsBy: (millis: number) => {
    fakeTelegramState.sendDelayMillis = millis;
  },
  holdSends: () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    fakeTelegramState.sendHold = promise;
    return () => resolve(undefined);
  },
  answerChatActionsWith: (answer: ChatActionAnswer) => {
    fakeTelegramState.chatActionAnswer = answer;
  },
  fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url.endsWith("/sendChatAction")) {
      return answerChatAction(request);
    }
    if (request.url.endsWith("/setMessageReaction")) {
      return answerReaction(request);
    }
    if (
      request.url.endsWith("/editMessageText") ||
      request.url.endsWith("/editMessageReplyMarkup")
    ) {
      return answerEdit(request);
    }
    if (request.url.endsWith("/sendDocument")) {
      return answerDocument(request);
    }
    if (request.url.endsWith("/sendPhoto")) {
      return answerPhoto(request);
    }
    if (request.url.endsWith("/sendMediaGroup")) {
      return answerAlbum(request);
    }
    if (request.url.endsWith("/answerCallbackQuery")) {
      return answerPressAnswer(request);
    }
    fakeTelegramState.chatActionsAtSends.push(
      fakeTelegramState.chatActions.length
    );
    fakeTelegramState.sent.push({
      url: request.url,
      body: await request.json(),
    });
    if (fakeTelegramState.sendDelayMillis > 0) {
      await Effect.runPromise(Effect.sleep(fakeTelegramState.sendDelayMillis));
    }
    await fakeTelegramState.sendHold;
    if (fakeTelegramState.answer === "lose-confirmation") {
      throw new TypeError("The connection dropped before Telegram answered");
    }
    if (
      fakeTelegramState.answer === "refuse" ||
      fakeTelegramState.sent.length >= fakeTelegramState.refusedFromSend
    ) {
      return Response.json(
        { ok: false, description: "Bad Request: chat not found" },
        { status: 400 }
      );
    }
    return Response.json({
      ok: true,
      result: {
        message_id: fakeTelegramMessageIdAt(fakeTelegramState.sent.length - 1),
      },
    });
  },
};

const recordedDataPoints: AnalyticsEngineDataPoint[] = [];

const metricsState = { failing: false };

const isModelStepPoint = (dataPoint: AnalyticsEngineDataPoint) =>
  dataPoint.blobs?.[0] === "model_step";

const isFrictionPoint = (dataPoint: AnalyticsEngineDataPoint) =>
  [...frictionKinds, "invalid_tool_input"].some(
    (kind) => dataPoint.blobs?.[0] === kind
  );

export const fakeMetrics = {
  get dataPoints(): readonly AnalyticsEngineDataPoint[] {
    return recordedDataPoints.filter(
      (point) => !(isModelStepPoint(point) || isFrictionPoint(point))
    );
  },
  get modelStepDataPoints(): readonly AnalyticsEngineDataPoint[] {
    return recordedDataPoints.filter(isModelStepPoint);
  },
  get frictionDataPoints(): readonly AnalyticsEngineDataPoint[] {
    return recordedDataPoints.filter(isFrictionPoint);
  },
  failWrites: () => {
    metricsState.failing = true;
  },
  dataset: {
    writeDataPoint: (dataPoint?: AnalyticsEngineDataPoint) => {
      if (metricsState.failing) {
        throw new Error("Analytics Engine is down");
      }
      if (dataPoint !== undefined) {
        recordedDataPoints.push(dataPoint);
      }
    },
  } satisfies AnalyticsEngineDataset,
};

export const fakeReplyPrefix = "You said: ";

const lastOwnerText = (
  prompt: MockLanguageModelV4["doGenerateCalls"][number]["prompt"]
) => {
  const message = prompt.findLast((candidate) => candidate.role === "user");
  return message === undefined
    ? ""
    : textAfterContextBlock(userTextOf(message));
};

export interface ScriptedToolCall {
  readonly tool: string;
  readonly input: Record<string, unknown>;
  readonly refusedInput?: true;
}

export interface ScriptedUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly reasoningTokens?: number;
}

export type ScriptedModelStep =
  | ({ readonly say: string } & ScriptedUsage)
  | { readonly error: string }
  | {
      readonly callTools: readonly ScriptedToolCall[];
      readonly say?: string;
    }
  | ({
      readonly callTool: string;
      readonly times?: number;
      readonly refusedInput?: true;
      readonly input:
        | Record<string, unknown>
        | ((
            previousToolOutput: Record<string, unknown>
          ) => Record<string, unknown>);
    } & ScriptedUsage);

export type ModelPrompt =
  MockLanguageModelV4["doGenerateCalls"][number]["prompt"];

const userTextOf = (message: ModelPrompt[number]) =>
  message.role === "user"
    ? message.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n")
    : "";

export const lastUserTextOf = (prompt: ModelPrompt) =>
  prompt.map(userTextOf).findLast((text) => text !== "") ?? "";

export const systemTextOf = (prompt: ModelPrompt) => {
  const system = prompt.find((message) => message.role === "system");
  return system?.role === "system" ? system.content : "";
};

const blockOf = (text: string) =>
  text.startsWith(turnContextLabel) || text.startsWith(runBlockLabel)
    ? text.slice(0, text.length - textAfterContextBlock(text).length)
    : text;

export const contextBlockOf = (prompt: ModelPrompt, label: string) =>
  blockOf(
    prompt.map(userTextOf).findLast((text) => text.startsWith(label)) ?? ""
  );

export const ownerContextBlockOf = (prompt: ModelPrompt) =>
  contextBlockOf(prompt, ownerContextLabel);

export const ownerTextsOf = (prompt: ModelPrompt) =>
  prompt
    .map(userTextOf)
    .filter((text) => text !== "" && !text.startsWith(ownerContextLabel))
    .map(textAfterContextBlock);

export const instructionsAndContextOf = (prompt: ModelPrompt) =>
  [
    systemTextOf(prompt),
    contextBlockOf(prompt, ownerContextLabel),
    contextBlockOf(prompt, turnContextLabel),
    contextBlockOf(prompt, runBlockLabel),
  ].join("\n");

export const offeredChangeRulePhrase =
  "Never ask the Owner to type yes when a button can do the work.";

export const mainConversationRulePhrases = [
  "When the Owner asks for a change, do it with its own tool.",
  "Offer a change that the Owner did not ask for with make_proposal in the same reply, when a clear fix or a clear set of changes exists. An old Open Loop to close, a plan, and a set of writes to a connected service are examples. Write a text of your own before the call, which answers the message of the Owner, because code adds only the buttons and what each one does.",
  "Some instructions tell you to make a change yourself, such as to keep a Note or to set a follow-up. Such a change needs no Proposal.",
  "When no clear action exists, ask the Owner or report the fact in your reply.",
];

export const sideSessionRulePhrases = [
  "Make a Proposal only when all of these are true:\n- You read a concrete problem in the data of the Owner in this run, or the stored prompt asks for a change.\n- You cannot make that change yourself.\n- A clear fix or a small set of fixes exists.\nWhen one of these is not true, make no Proposal. A change that you can make yourself follows your other rules. Report the facts in your message. You can ask the Owner there, but your work must not need the reply.\nWhen the one clear fix is one call to a connected service, call call_mcp_tool. For a small set of fixes, or for a change in the data that you keep about the Owner, such as to drop stale Open Loops, call make_proposal.",
  'Then say in your message that the change waits for a tap. An example for a connected service is "I can move it to 11:00, tap Approve". After make_proposal, ask for a tap on its button.',
];

const lastToolOutput = (prompt: ModelPrompt): Record<string, unknown> => {
  const message = prompt.findLast((candidate) => candidate.role === "tool");
  const part = message?.content.find(
    (candidate) => candidate.type === "tool-result"
  );
  return part?.type === "tool-result" &&
    part.output.type === "json" &&
    typeof part.output.value === "object" &&
    part.output.value !== null &&
    !Array.isArray(part.output.value)
    ? { ...part.output.value }
    : {};
};

const modelScript: ScriptedModelStep[] = [];

export const scriptModel = (steps: readonly ScriptedModelStep[]) => {
  modelScript.splice(0, modelScript.length, ...steps);
};

const refusedInputCallIds = new Set<string>();
const undecodedToolCalls: string[] = [];

const scriptedCallId = (suffix: string) =>
  `call-${modelScript.length}${suffix}`;

const expectRefusal = (callId: string, refused: true | undefined) => {
  if (refused === true) {
    refusedInputCallIds.add(callId);
  } else {
    refusedInputCallIds.delete(callId);
  }
  return callId;
};

const invalidInputText = "Invalid input for tool";

const isInvalidInputResult = ({ output }: { readonly output: unknown }) =>
  typeof output === "object" &&
  output !== null &&
  "type" in output &&
  (output.type === "error-text" || output.type === "error-json") &&
  "value" in output &&
  JSON.stringify(output.value).includes(invalidInputText);

const noteUndecodedToolCalls = (prompt: ModelPrompt) => {
  const last = prompt.at(-1);
  if (last?.role !== "tool") {
    return;
  }
  for (const part of last.content) {
    if (
      part.type === "tool-result" &&
      isInvalidInputResult(part) &&
      !refusedInputCallIds.has(part.toolCallId)
    ) {
      undecodedToolCalls.push(part.toolName);
    }
  }
};

export const takeUndecodedToolCalls = () => undecodedToolCalls.splice(0);

const scriptedToolCalls = (calls: readonly ScriptedToolCall[]) =>
  calls.map((call, index) => ({
    type: "tool-call" as const,
    toolCallId: expectRefusal(scriptedCallId(`-${index}`), call.refusedInput),
    toolName: call.tool,
    input: JSON.stringify(call.input),
  }));

const scriptedContent = (
  step: Exclude<ScriptedModelStep, { readonly error: string }>,
  prompt: ModelPrompt
) => {
  if ("callTools" in step) {
    const calls = scriptedToolCalls(step.callTools);
    return step.say === undefined
      ? calls
      : [{ type: "text" as const, text: step.say }, ...calls];
  }
  if ("say" in step) {
    return [{ type: "text", text: step.say }] as const;
  }
  return Array.from({ length: step.times ?? 1 }, (_, index) => ({
    type: "tool-call" as const,
    toolCallId: expectRefusal(
      scriptedCallId(index === 0 ? "" : `-${index}`),
      step.refusedInput
    ),
    toolName: step.callTool,
    input: JSON.stringify(
      typeof step.input === "function"
        ? step.input(lastToolOutput(prompt))
        : step.input
    ),
  }));
};

const defaultModelFailureMessage = "The model provider is down";

const modelFailure = { remaining: 0, message: defaultModelFailureMessage };

const usageOf = ({
  inputTokens = 42,
  outputTokens = 7,
  reasoningTokens = 0,
}: ScriptedUsage) => ({
  inputTokens: {
    total: inputTokens,
    noCache: inputTokens - 12,
    cacheRead: 12,
    cacheWrite: 0,
  },
  outputTokens: {
    total: outputTokens,
    text: Math.max(0, outputTokens - reasoningTokens),
    reasoning: reasoningTokens,
  },
});

const scriptedUsageOf = (
  scripted: ScriptedModelStep | undefined
): ScriptedUsage =>
  scripted !== undefined && !("error" in scripted) && !("callTools" in scripted)
    ? scripted
    : {};

const withinOutputLimit = (
  usage: ScriptedUsage,
  maxOutputTokens: number | undefined
) =>
  maxOutputTokens !== undefined &&
  usage.outputTokens !== undefined &&
  usage.outputTokens > maxOutputTokens
    ? {
        usage: { ...usage, outputTokens: maxOutputTokens },
        reachedOutputLimit: true,
      }
    : { usage, reachedOutputLimit: false };

const finishReasonOf = ({
  callsTool,
  reachedOutputLimit,
}: {
  readonly callsTool: boolean;
  readonly reachedOutputLimit: boolean;
}) => {
  if (reachedOutputLimit) {
    return { unified: "length", raw: "length" } as const;
  }
  return callsTool
    ? ({ unified: "tool-calls", raw: "tool_calls" } as const)
    : ({ unified: "stop", raw: "stop" } as const);
};

let releaseModel = Promise.resolve();
let callsBeforeHold = 0;

export const fakeModelRoute = { supportsToolReferences: true };

export const fakePrices = {
  inputUsdPerMillion: 2,
  cachedInputUsdPerMillion: 0.1,
  cacheWriteUsdPerMillion: 4,
  outputUsdPerMillion: 10,
} as const;

export const fakeModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-reply-model",
  doGenerate: async (options) => {
    fakeTelegramState.chatActionsAtModelCalls.push(
      fakeTelegramState.chatActions.length
    );
    if (fakeModel.doGenerateCalls.length > callsBeforeHold) {
      await releaseModel;
    }
    options.abortSignal?.throwIfAborted();
    noteUndecodedToolCalls(options.prompt);
    if (modelFailure.remaining > 0) {
      modelFailure.remaining -= 1;
      throw new Error(modelFailure.message);
    }
    const scripted = modelScript.shift();
    if (scripted !== undefined && "error" in scripted) {
      throw new Error(scripted.error);
    }
    const callsTool =
      scripted !== undefined &&
      ("callTool" in scripted || "callTools" in scripted);
    const { usage, reachedOutputLimit } = withinOutputLimit(
      scriptedUsageOf(scripted),
      options.maxOutputTokens
    );
    return {
      content:
        scripted === undefined
          ? [
              {
                type: "text",
                text: `${fakeReplyPrefix}${lastOwnerText(options.prompt)}`,
              },
            ]
          : [...scriptedContent(scripted, options.prompt)],
      finishReason: finishReasonOf({ callsTool, reachedOutputLimit }),
      usage: usageOf(usage),
      warnings: [],
    };
  },
});

export type ScriptedReview =
  | { readonly answer: "allow" | "ask" }
  | { readonly answer: "ask" | "refuse"; readonly reason: string }
  | { readonly text: string }
  | { readonly error: string }
  | { readonly hang: true }
  | {
      readonly answerTo: (
        request: ReviewRequest
      ) => Exclude<ScriptedReview, { readonly answerTo: unknown }>;
    };

const reviewScript: ScriptedReview[] = [];

export const scriptReviewer = (reviews: readonly ScriptedReview[]) => {
  reviewScript.splice(0, reviewScript.length, ...reviews);
};

const unscriptedReview = "No review is scripted";

const reviewTextOf = (review: ScriptedReview | undefined) => {
  if (review === undefined) {
    return unscriptedReview;
  }
  return "text" in review ? review.text : JSON.stringify(review);
};

const decodeReviewRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(ReviewRequestSchema)
);

export const reviewRequestsOf = () =>
  fakeReviewerModel.doGenerateCalls.map(({ prompt }) =>
    decodeReviewRequest(lastUserTextOf(prompt))
  );

export const fakeReviewerModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-reviewer-model",
  doGenerate: async (options) => {
    const next = reviewScript.shift();
    const scripted =
      next !== undefined && "answerTo" in next
        ? next.answerTo(decodeReviewRequest(lastUserTextOf(options.prompt)))
        : next;
    if (scripted !== undefined && "error" in scripted) {
      throw new Error(scripted.error);
    }
    if (scripted !== undefined && "hang" in scripted) {
      const stopped = Promise.withResolvers<undefined>();
      options.abortSignal?.addEventListener("abort", () =>
        stopped.reject(new Error("The review was stopped"))
      );
      await stopped.promise;
    }
    return {
      content: [{ type: "text", text: reviewTextOf(scripted) }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: usageOf({}),
      warnings: [],
    };
  },
});

export type ScriptedStyleWrite =
  | { readonly changes: readonly Record<string, unknown>[] }
  | { readonly text: string }
  | { readonly error: string }
  | { readonly hang: true }
  | {
      readonly answerTo: (
        request: StyleWriterRequest
      ) => readonly Record<string, unknown>[];
    };

const styleWriterScript: ScriptedStyleWrite[] = [];

export const scriptStyleWriter = (writes: readonly ScriptedStyleWrite[]) => {
  styleWriterScript.splice(0, styleWriterScript.length, ...writes);
};

const decodeStyleWriterRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(StyleWriterRequestSchema)
);

export const styleWriterRequestsOf = () =>
  fakeStyleWriterModel.doGenerateCalls.map(({ prompt }) =>
    decodeStyleWriterRequest(lastUserTextOf(prompt))
  );

const unscriptedStyleWrite = "No answer of the style writer is scripted";

const styleWriteTextOf = (
  write: ScriptedStyleWrite | undefined,
  prompt: ModelPrompt
) => {
  if (write === undefined) {
    return unscriptedStyleWrite;
  }
  if ("answerTo" in write) {
    const request = decodeStyleWriterRequest(lastUserTextOf(prompt));
    return JSON.stringify({ changes: write.answerTo(request) });
  }
  return "text" in write ? write.text : JSON.stringify(write);
};

export const fakeStyleWriterModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-style-writer-model",
  doGenerate: async (options) => {
    const scripted = styleWriterScript.shift();
    if (scripted !== undefined && "error" in scripted) {
      throw new Error(scripted.error);
    }
    if (scripted !== undefined && "hang" in scripted) {
      const stopped = Promise.withResolvers<undefined>();
      options.abortSignal?.addEventListener("abort", () =>
        stopped.reject(new Error("The style writer was stopped"))
      );
      await stopped.promise;
    }
    return {
      content: [
        { type: "text", text: styleWriteTextOf(scripted, options.prompt) },
      ],
      finishReason: { unified: "stop", raw: "stop" },
      usage: usageOf({}),
      warnings: [],
    };
  },
});

export type ScriptedMemoryReview =
  | { readonly changes: readonly Record<string, unknown>[] }
  | { readonly text: string }
  | { readonly error: string }
  | {
      readonly answerTo: (
        request: MemoryReviewRequest
      ) => readonly Record<string, unknown>[];
    };

const memoryReviewScript: ScriptedMemoryReview[] = [];

const memoryReviewHold = { released: Promise.resolve() as Promise<undefined> };

export const scriptMemoryReview = (
  reviews: readonly ScriptedMemoryReview[]
) => {
  memoryReviewScript.splice(0, memoryReviewScript.length, ...reviews);
};

export const holdMemoryReview = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  memoryReviewHold.released = promise;
  onTestFinished(() => resolve(undefined));
  return () => resolve(undefined);
};

const decodeMemoryReviewRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(MemoryReviewRequestSchema)
);

export const memoryReviewRequestsOf = () =>
  fakeMemoryReviewModel.doGenerateCalls.map(({ prompt }) =>
    decodeMemoryReviewRequest(lastUserTextOf(prompt))
  );

const memoryReviewTextOf = (
  review: ScriptedMemoryReview | undefined,
  prompt: ModelPrompt
) => {
  if (review === undefined) {
    return JSON.stringify({ changes: [] });
  }
  if ("answerTo" in review) {
    const request = decodeMemoryReviewRequest(lastUserTextOf(prompt));
    return JSON.stringify({ changes: review.answerTo(request) });
  }
  return "text" in review ? review.text : JSON.stringify(review);
};

export const fakeMemoryReviewModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-memory-review-model",
  doGenerate: async (options) => {
    await memoryReviewHold.released;
    const scripted = memoryReviewScript.shift();
    if (scripted !== undefined && "error" in scripted) {
      throw new Error(scripted.error);
    }
    return {
      content: [
        { type: "text", text: memoryReviewTextOf(scripted, options.prompt) },
      ],
      finishReason: { unified: "stop", raw: "stop" },
      usage: usageOf({}),
      warnings: [],
    };
  },
});

export type ScriptedGoalReview = (
  request: GoalReviewRequest
) => Record<string, unknown> | string;

const goalReviewScript: ScriptedGoalReview[] = [];

export const scriptGoalReview = (reviews: readonly ScriptedGoalReview[]) => {
  goalReviewScript.splice(0, goalReviewScript.length, ...reviews);
};

const decodeGoalReviewRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(GoalReviewRequestSchema)
);

export const goalReviewRequestsOf = () =>
  fakeGoalReviewModel.doGenerateCalls.map(({ prompt }) =>
    decodeGoalReviewRequest(lastUserTextOf(prompt))
  );

export const fakeGoalReviewModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-goal-review-model",
  doGenerate: ({ prompt }) => {
    const review = goalReviewScript.shift();
    const answer =
      review === undefined
        ? {}
        : review(decodeGoalReviewRequest(lastUserTextOf(prompt)));
    return Promise.resolve({
      content: [
        {
          type: "text",
          text: typeof answer === "string" ? answer : JSON.stringify(answer),
        },
      ],
      finishReason: { unified: "stop", raw: "stop" },
      usage: usageOf({}),
      warnings: [],
    });
  },
});

export type ScriptedReminderCheck =
  | ((request: ReminderCheckRequest) => Record<string, unknown> | string)
  | { readonly error: string };

const reminderCheckScript: ScriptedReminderCheck[] = [];

const reminderCheckHold = {
  released: Promise.resolve() as Promise<undefined>,
};

export const scriptReminderCheck = (
  checks: readonly ScriptedReminderCheck[]
) => {
  reminderCheckScript.splice(0, reminderCheckScript.length, ...checks);
};

export const holdReminderCheck = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  reminderCheckHold.released = promise;
  onTestFinished(() => resolve(undefined));
  return () => resolve(undefined);
};

const decodeReminderCheckRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(ReminderCheckRequestSchema)
);

export const reminderCheckRequestsOf = () =>
  fakeReminderCheckModel.doGenerateCalls.map(({ prompt }) =>
    decodeReminderCheckRequest(lastUserTextOf(prompt))
  );

export const fakeReminderCheckModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-reminder-check-model",
  doGenerate: async ({ prompt }) => {
    const scripted = reminderCheckScript.shift();
    await reminderCheckHold.released;
    if (scripted !== undefined && "error" in scripted) {
      throw new Error(scripted.error);
    }
    const answer =
      scripted?.(decodeReminderCheckRequest(lastUserTextOf(prompt))) ?? {};
    return {
      content: [
        {
          type: "text",
          text: typeof answer === "string" ? answer : JSON.stringify(answer),
        },
      ],
      finishReason: { unified: "stop", raw: "stop" },
      usage: usageOf({}),
      warnings: [],
    };
  },
});

export type ScriptedOutcomeReview =
  | {
      readonly message: string;
      readonly label: string;
      readonly [extra: string]: string;
    }
  | { readonly text: string }
  | { readonly error: string };

const outcomeReviewScript: ScriptedOutcomeReview[] = [];

const outcomeReviewHold = { released: Promise.resolve() as Promise<undefined> };

export const scriptOutcomeReview = (
  reviews: readonly ScriptedOutcomeReview[]
) => {
  outcomeReviewScript.splice(0, outcomeReviewScript.length, ...reviews);
};

const goalHelpLabelScript: OutcomeLabel[] = [];

export const scriptGoalHelpLabels = (labels: readonly OutcomeLabel[]) => {
  goalHelpLabelScript.splice(0, goalHelpLabelScript.length, ...labels);
};

const decodeGoalHelpReviewRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(GoalHelpReviewRequestSchema)
);

const isGoalHelpReview = (prompt: ModelPrompt) =>
  prompt.some(
    ({ role, content }) =>
      role === "system" && String(content).startsWith(goalHelpReviewMarker)
  );

export const goalHelpReviewRequestsOf = () =>
  fakeOutcomeReviewModel.doGenerateCalls
    .filter(({ prompt }) => isGoalHelpReview(prompt))
    .map(({ prompt }) => decodeGoalHelpReviewRequest(lastUserTextOf(prompt)));

const goalHelpLabelOf = (prompt: ModelPrompt) =>
  JSON.stringify({
    message: decodeGoalHelpReviewRequest(lastUserTextOf(prompt)).help.id,
    label: goalHelpLabelScript.shift() ?? "unclear",
  });

export const holdOutcomeReview = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  outcomeReviewHold.released = promise;
  onTestFinished(() => resolve(undefined));
  return () => resolve(undefined);
};

const decodeOutcomeReviewRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(OutcomeReviewRequestSchema)
);

const decodeHabitReviewRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(HabitReviewRequestSchema)
);

const isHabitReview = (prompt: ModelPrompt) =>
  prompt.some(
    ({ role, content }) =>
      role === "system" && String(content).startsWith(habitReviewMarker)
  );

export const outcomeReviewRequestsOf = () =>
  fakeOutcomeReviewModel.doGenerateCalls
    .filter(({ prompt }) => !isHabitReview(prompt) && !isGoalHelpReview(prompt))
    .map(({ prompt }) => decodeOutcomeReviewRequest(lastUserTextOf(prompt)));

export const habitReviewRequestsOf = () =>
  fakeOutcomeReviewModel.doGenerateCalls
    .filter(({ prompt }) => isHabitReview(prompt))
    .map(({ prompt }) => decodeHabitReviewRequest(lastUserTextOf(prompt)));

const outcomeReviewTextOf = (
  review: ScriptedOutcomeReview | undefined,
  prompt: ModelPrompt
) => {
  if (review === undefined && isHabitReview(prompt)) {
    return JSON.stringify({ habit: "no_change" });
  }
  if (review === undefined) {
    const { proactiveMessage } = decodeOutcomeReviewRequest(
      lastUserTextOf(prompt)
    );
    return JSON.stringify({ message: proactiveMessage.id, label: "unclear" });
  }
  return "text" in review ? review.text : JSON.stringify(review);
};

export const fakeOutcomeReviewModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-outcome-review-model",
  doGenerate: async (options) => {
    await outcomeReviewHold.released;
    if (isGoalHelpReview(options.prompt)) {
      return {
        content: [{ type: "text", text: goalHelpLabelOf(options.prompt) }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: usageOf({}),
        warnings: [],
      };
    }
    const scripted = outcomeReviewScript.shift();
    if (scripted !== undefined && "error" in scripted) {
      throw new Error(scripted.error);
    }
    return {
      content: [
        { type: "text", text: outcomeReviewTextOf(scripted, options.prompt) },
      ],
      finishReason: { unified: "stop", raw: "stop" },
      usage: usageOf({}),
      warnings: [],
    };
  },
});

const defaultStyleWriterLimits = { timeoutMillis: 45_000 };

export const fakeStyleWriterLimits = { ...defaultStyleWriterLimits };

export const holdModel = (answeredCalls = 0) => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  releaseModel = promise;
  callsBeforeHold = answeredCalls;
  onTestFinished(() => resolve(undefined));
  return () => resolve(undefined);
};

export const failModel = (
  times: number,
  message = defaultModelFailureMessage
) => {
  modelFailure.remaining = times;
  modelFailure.message = message;
};

export const fakeModelLimits = {
  attemptTimeoutMillis,
  turnTimeLimitMillis: defaultBehaviorConfig.turnTimeLimitMillis,
};

export const fakeToolApprovalExpiryMillis = 60 * 60 * 1000;

export const defaultFakeToolDescription = "Keep a word";

export const fakeTool = {
  name: "keep_note",
  description: defaultFakeToolDescription,
  kept: [] as string[],
  failWith: undefined as string | undefined,
  namesItsChange: false,
  callClass: "Lasting" as "Lasting" | "Undoable",
};

export const fakeLastingTools = new Set<string>();

export const fakeUntappedTools = new Set<string>();

export const defaultTestMaxRestarts = 2;

export const defaultTestTraceRetentionDays =
  TraceRetentionDaysSchema.make(3650);

export const fakeTraceRetention = {
  days: defaultTestTraceRetentionDays,
};

export const fakeBurstWait = {
  quietMillis: 0,
  maxWaitMillis: 0,
  maxRestarts: defaultTestMaxRestarts,
};

const defaultReviewLimits = {
  timeoutMillis: 45_000,
  dailyTokenBudget: 200_000,
};

export const fakeReviewLimits = { ...defaultReviewLimits };

export const fakeForgetSteps: ForgetStep[] = [];

export const fakeFileDeletes = { failuresLeft: 0 };

export const fakeFilePuts = {
  failuresLeft: 0,
  beforePut: undefined as (() => Promise<void>) | undefined,
};

export const fakeFileBucketOf = (bucket: R2Bucket): FileBucket => ({
  put: (async (...call: Parameters<R2Bucket["put"]>) => {
    if (fakeFilePuts.failuresLeft > 0) {
      fakeFilePuts.failuresLeft -= 1;
      throw new Error("The fake R2 put failed");
    }
    await fakeFilePuts.beforePut?.();
    return await bucket.put(...call);
  }) as FileBucket["put"],
  get: bucket.get.bind(bucket),
  list: bucket.list.bind(bucket),
  delete: async (keys) => {
    if (fakeFileDeletes.failuresLeft > 0) {
      fakeFileDeletes.failuresLeft -= 1;
      throw new Error("The fake R2 delete failed");
    }
    await bucket.delete(keys);
  },
});

export const fakeTranscription = {
  text: "",
  fails: false,
  calls: 0,
};

export const fakeExtraction = {
  text: "",
  finishReason: "stop" as "stop" | "length",
};

export const fakeExtractorModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-extractor-model",
  doGenerate: () =>
    Promise.resolve({
      content: [{ type: "text", text: fakeExtraction.text }],
      finishReason: {
        unified: fakeExtraction.finishReason,
        raw: fakeExtraction.finishReason,
      },
      usage: {
        inputTokens: {
          total: 1000,
          noCache: 1000,
          cacheRead: 0,
          cacheWrite: 0,
        },
        outputTokens: { total: 100, text: 100, reasoning: 0 },
      },
      warnings: [],
    }),
});

export const fakeToolPlacement = {
  overRpc: false,
  rpcCalls: [] as string[],
};

export const resetFakes = () => {
  fakeToolPlacement.overRpc = false;
  fakeToolPlacement.rpcCalls.length = 0;
  fakeModelRoute.supportsToolReferences = true;
  Object.assign(fakeExtraction, { text: "", finishReason: "stop" });
  fakeExtractorModel.doGenerateCalls.length = 0;
  Object.assign(fakeTranscription, { text: "", fails: false, calls: 0 });
  fakeForgetSteps.length = 0;
  fakeFileDeletes.failuresLeft = 0;
  fakeFilePuts.failuresLeft = 0;
  fakeFilePuts.beforePut = undefined;
  fakeApp.reset();
  fakeWebSearch.reset();
  fakeBrowser.reset();
  fakePagePictures.reset();
  resetPageLookModel();
  fakeOwnerBrowser.reset();
  fakeMcpServer.reset();
  fakeOperatorClients.secret = undefined;
  fakeCatalogServer.url = undefined;
  Object.assign(fakeMcpLimits, defaultFakeMcpLimits);
  fakeTraceRetention.days = defaultTestTraceRetentionDays;
  fakeBurstWait.quietMillis = 0;
  fakeBurstWait.maxWaitMillis = 0;
  fakeBurstWait.maxRestarts = defaultTestMaxRestarts;
  modelScript.length = 0;
  refusedInputCallIds.clear();
  undecodedToolCalls.length = 0;
  fakeTool.kept = [];
  fakeLastingTools.clear();
  fakeUntappedTools.clear();
  fakeTool.description = defaultFakeToolDescription;
  fakeTool.failWith = undefined;
  fakeTool.namesItsChange = false;
  fakeTool.callClass = "Lasting";
  modelFailure.remaining = 0;
  modelFailure.message = defaultModelFailureMessage;
  recordedDataPoints.length = 0;
  metricsState.failing = false;
  fakeTelegramState.sent = [];
  fakeTelegramState.documents = [];
  fakeTelegramState.documentsRefused = false;
  fakeTelegramState.documentAnswersLost = false;
  fakeTelegramState.photos = [];
  fakeTelegramState.albums = [];
  fakeTelegramState.photosRefused = false;
  fakeTelegramState.reactions = [];
  fakeTelegramState.answer = "confirm";
  fakeTelegramState.chatActions = [];
  fakeTelegramState.chatActionAnswer = "confirm";
  fakeTelegramState.chatActionsAtModelCalls = [];
  fakeTelegramState.chatActionsAtSends = [];
  fakeTelegramState.sendDelayMillis = 0;
  fakeTelegramState.sendHold = Promise.resolve(undefined);
  fakeTelegramState.refusedFromSend = Number.POSITIVE_INFINITY;
  fakeTelegramState.edits = [];
  fakeTelegramState.editHold = Promise.resolve(undefined);
  fakeTelegramState.editsToRefuse = 0;
  fakeTelegramState.pressAnswers = [];
  fakeTelegramState.pressAnswerHold = Promise.resolve(undefined);
  fakeCompletion.failures = 0;
  fakeCompletion.failuresAfterCommit = 0;
  fakeModel.doGenerateCalls.length = 0;
  reviewScript.length = 0;
  fakeReviewerModel.doGenerateCalls.length = 0;
  Object.assign(fakeReviewLimits, defaultReviewLimits);
  memoryReviewScript.length = 0;
  memoryReviewHold.released = Promise.resolve(undefined);
  fakeMemoryReviewModel.doGenerateCalls.length = 0;
  goalReviewScript.length = 0;
  fakeGoalReviewModel.doGenerateCalls.length = 0;
  reminderCheckScript.length = 0;
  reminderCheckHold.released = Promise.resolve(undefined);
  fakeReminderCheckModel.doGenerateCalls.length = 0;
  outcomeReviewScript.length = 0;
  goalHelpLabelScript.length = 0;
  outcomeReviewHold.released = Promise.resolve(undefined);
  fakeOutcomeReviewModel.doGenerateCalls.length = 0;
  styleWriterScript.length = 0;
  fakeStyleWriterModel.doGenerateCalls.length = 0;
  Object.assign(fakeStyleWriterLimits, defaultStyleWriterLimits);
  releaseModel = Promise.resolve();
  callsBeforeHold = 0;
  fakeModelLimits.attemptTimeoutMillis = attemptTimeoutMillis;
  fakeModelLimits.turnTimeLimitMillis =
    defaultBehaviorConfig.turnTimeLimitMillis;
};

export const fakeWebSearchResults: readonly WebSearchResult[] = [
  1, 2, 3, 4, 5, 6,
].map((position) => ({
  url: `https://found.example/${position}`,
  title: `Found page ${position}`,
  description: `What page ${position} says`,
}));

const fakeWebSearchState = {
  isOn: true,
  queries: [] as WebSearchQuery[],
  results: fakeWebSearchResults,
  failure: undefined as WebSearchFailed["reason"] | undefined,
  hold: Promise.resolve() as Promise<undefined>,
};

export const fakeWebSearch = {
  provider: "exa" as const,
  get queries(): readonly WebSearchQuery[] {
    return fakeWebSearchState.queries;
  },
  answerWith: (results: readonly WebSearchResult[]) => {
    fakeWebSearchState.results = results;
  },
  failWith: (reason: WebSearchFailed["reason"]) => {
    fakeWebSearchState.failure = reason;
  },
  turnOff: () => {
    fakeWebSearchState.isOn = false;
  },
  holdAnswers: () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    fakeWebSearchState.hold = promise;
    return () => resolve(undefined);
  },
  reset: () => {
    fakeWebSearchState.isOn = true;
    fakeWebSearchState.hold = Promise.resolve(undefined);
    fakeWebSearchState.queries = [];
    fakeWebSearchState.results = fakeWebSearchResults;
    fakeWebSearchState.failure = undefined;
  },
};

const answeringWebSearch: WebSearchEngine = {
  provider: fakeWebSearch.provider,
  search: (query) =>
    Effect.suspend(() => {
      fakeWebSearchState.queries.push(query);
      const { failure, results, hold } = fakeWebSearchState;
      return Effect.promise(() => hold).pipe(
        Effect.andThen(
          failure === undefined
            ? Effect.succeed(results)
            : Effect.fail(new WebSearchFailed({ reason: failure }))
        )
      );
    }),
};

const currentWebSearch = (): WebSearch["Service"] =>
  fakeWebSearchState.isOn
    ? { isOn: true, ...answeringWebSearch }
    : { isOn: false };

export const fakeWebSearchLayer = Layer.sync(WebSearch, currentWebSearch);

export const burstInputTexts = (...texts: readonly string[]) =>
  texts.map(
    (text, index) => `${burstMessageLabel(index + 1, texts.length)}\n${text}`
  );

export const fakeMcpServerUrl = "https://mcp.test.example/mcp";

export const fakeMcpServer = createFakeMcpServer();

export const mcpHubWakes = { count: 0 };

export const fakeOperatorClients = {
  secret: undefined as string | undefined,
};

export const fakeCatalogServer = {
  url: undefined as string | undefined,
};

const defaultFakeMcpLimits = {
  approvalReadTimeoutMillis: 15_000,
  callTimeoutMillis: 30_000,
  resultMaxCharacters: 8000,
};

export const fakeMcpLimits = { ...defaultFakeMcpLimits };

export const fakeCompletion = { failures: 0, failuresAfterCommit: 0 };

export interface FakePage {
  readonly markdown?: string;
  readonly status?: number;
  readonly title?: string;
  readonly finalUrl?: string;
  readonly answerStatus?: number;
  readonly browserMillis?: number;
  readonly throws?: true;
}

export const fakePageMarkdownOf = (url: string) =>
  `# The page at ${url}\n\nThe ferry leaves at 9. More at https://linked.example/next.`;

export const fakeBrowserMillis = 2000;

const fakeBrowserState = {
  reads: [] as string[],
  pages: new Map<string, FakePage>(),
  hold: Promise.resolve() as Promise<undefined>,
};

const fakePageResponseOf = (url: string, page: FakePage) => {
  const browserMillis = page.browserMillis ?? fakeBrowserMillis;
  const headers = { "X-Browser-Ms-Used": String(browserMillis) };
  return page.answerStatus === undefined
    ? Response.json(
        {
          success: true,
          result: page.markdown ?? fakePageMarkdownOf(url),
          meta: {
            status: page.status ?? 200,
            title: page.title ?? "A page",
            finalUrl: page.finalUrl ?? url,
          },
        },
        { headers }
      )
    : Response.json(
        { success: false, errors: [{ message: "failed", code: 2001 }] },
        { status: page.answerStatus, headers }
      );
};

export const fakeBrowser = {
  get reads(): readonly string[] {
    return fakeBrowserState.reads;
  },
  answer: (url: string, page: FakePage) => {
    fakeBrowserState.pages.set(url, page);
  },
  holdAnswers: () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    fakeBrowserState.hold = promise;
    return () => resolve(undefined);
  },
  reset: () => {
    fakeBrowserState.reads = [];
    fakeBrowserState.pages.clear();
    fakeBrowserState.hold = Promise.resolve(undefined);
  },
  binding: {
    quickAction: async (
      _action: "markdown",
      options: BrowserRunMarkdownOptions
    ) => {
      const url = "url" in options ? options.url : "";
      fakeBrowserState.reads.push(url);
      await fakeBrowserState.hold;
      const page = fakeBrowserState.pages.get(url) ?? {};
      if (page.throws === true) {
        throw new Error("The fake browser failed");
      }
      return fakePageResponseOf(url, page);
    },
  },
};

export const fakePageReaderLayer = bindingPageReader(fakeBrowser.binding);
