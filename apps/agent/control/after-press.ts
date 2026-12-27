import { Data, Effect, Schedule, Schema } from "effect";

import { SiteSwitchSchema } from "../browser-trial/booking-site/booking-record.ts";
import type { SiteSwitch } from "../browser-trial/booking-site/booking-record.ts";
import { fileFieldsOf } from "./attached-file.ts";
import { settledDelivery } from "./delivery.ts";
import { EditNotShown } from "./edit-not-shown.ts";
import type { FakeModelCall } from "./fake-model-call.ts";
import { laterMessageTimeout } from "./later-reply.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { isLookStep, runLookStep } from "./look-step.ts";
import { MessageNotShown } from "./message-not-shown.ts";
import { letNightCome, nightStep } from "./night-step.ts";
import { documentText, pressAnswerReader } from "./press-answer.ts";
import type { PressAnswerSources } from "./press-answer.ts";
import { pressTelegramButton, sendTelegramUpdate } from "./telegram-update.ts";

export const sampleTelegramUserId = 424_242;

const firstUpdateId = 2_000_000;
const firstMessageId = 2000;
const replyTimeout = "30 seconds";
const pollInterval = "100 millis";
const pressPrefix = "press: ";
const pressFirstPrefix = "press first: ";
const pressForMessagePrefix = "press for a message: ";
const waitEditPrefix = "wait-edit: ";
const waitSecondsPrefix = "wait-seconds: ";
const waitMessagePrefix = "wait-message: ";
const siteSwitchPrefix = "site-switch: ";

const decodeSiteSwitch = Schema.decodeUnknownEffect(SiteSwitchSchema);

export class PressNotShown extends Data.TaggedError("PressNotShown")<{
  readonly label: string;
  readonly newest: string;
}> {
  override get message() {
    return `No message has the button "${this.label}". The newest message: ${this.newest}`;
  }
}

export interface AfterPress {
  readonly messages: readonly string[];
  readonly firstIndex?: number;
  readonly seenMessages?: number | undefined;
  readonly workerUrl: URL;
  readonly secrets: {
    readonly TELEGRAM_WEBHOOK_SECRET: string;
    readonly OPERATOR_TOKEN: string;
  };
  readonly ownerId: string;
  readonly fakes: PressAnswerSources & {
    readonly modelCalls: () => readonly FakeModelCall[];
    readonly sentTelegramMessages: () => readonly FakeTelegramMessage[];
    readonly modelRequestOwnerTexts: () => readonly string[];
    readonly keepTelegramFile: (fileId: string, bytes: Buffer) => void;
  };
  readonly turnOnSiteSwitch?: (name: SiteSwitch) => Effect.Effect<void>;
  readonly fakeMcp: { readonly calls: () => readonly string[] } | undefined;
}

export const sentLine = ({ text, buttons = [] }: FakeTelegramMessage) =>
  `Telegram sendMessage: "${text}"${buttons.map((button) => ` [${button.text}]`).join("")}`;

const waitForNewMessage = Effect.fnUntraced(function* waitForNewMessage(
  label: string,
  sentBefore: number,
  { sentTelegramMessages }: AfterPress["fakes"]
) {
  const sent = yield* Effect.sync(() =>
    sentTelegramMessages().slice(sentBefore)
  ).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(pollInterval),
      until: (messages) => messages.length > 0,
    }),
    Effect.timeout(replyTimeout)
  );
  return [`Press of [${label}]`, ...sent.map(sentLine)];
});

const pressShownButton = Effect.fnUntraced(function* pressShownButton(
  label: string,
  index: number,
  {
    workerUrl,
    secrets,
    fakes,
    answersWith = "edit",
    onFirstMessage = false,
  }: AfterPress & {
    readonly answersWith?: "edit" | "message";
    readonly onFirstMessage?: boolean;
  }
) {
  const withButton = fakes
    .sentTelegramMessages()
    .filter(({ buttons = [] }) => buttons.some(({ text }) => text === label));
  const message = withButton.at(onFirstMessage ? 0 : -1);
  const button = message?.buttons?.find(({ text }) => text === label);
  const readAnswer = pressAnswerReader(fakes);
  const sentBefore = fakes.sentTelegramMessages().length;
  if (message === undefined || button === undefined) {
    const newest = fakes.sentTelegramMessages().at(-1);
    return yield* new PressNotShown({
      label,
      newest: newest === undefined ? "none" : sentLine(newest),
    });
  }
  yield* pressTelegramButton({
    workerUrl,
    webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
    press: {
      updateId: firstUpdateId + index,
      userId: sampleTelegramUserId,
      messageId: message.messageId ?? 0,
      data: button.callback_data ?? "",
    },
  });
  if (answersWith === "message") {
    return yield* waitForNewMessage(label, sentBefore, fakes);
  }
  const answer = yield* Effect.sync(readAnswer).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(pollInterval),
      until: (found) => found !== undefined,
    }),
    Effect.timeout(replyTimeout)
  );
  return [
    `Press of [${label}]`,
    ...(answer?.edit === undefined
      ? []
      : [`Telegram editMessageText: "${answer.edit.text}"`]),
    ...(answer?.documents ?? []).map(
      (document) => `Telegram sendDocument: ${documentText(document)}`
    ),
  ];
});

const mcpCallsLine = (fakeMcp: AfterPress["fakeMcp"]) =>
  `Fake MCP server tool calls: ${(fakeMcp?.calls() ?? []).join(", ")}`;

const waitForEdit = Effect.fnUntraced(function* waitForEdit(
  seconds: number,
  { fakes, fakeMcp }: AfterPress
) {
  const editsBefore = fakes.edits().length;
  const edit = yield* Effect.sync(() => fakes.edits()[editsBefore]).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(pollInterval),
      until: (found) => found !== undefined,
    }),
    Effect.timeoutOrElse({
      duration: `${seconds} seconds`,
      orElse: () => Effect.fail(new EditNotShown({ seconds })),
    })
  );
  return [
    `Telegram editMessageText within ${seconds} s: "${edit?.text}"`,
    mcpCallsLine(fakeMcp),
  ];
});

const waitForMessage = Effect.fnUntraced(function* waitForMessage(
  { text, since }: { readonly text: string; readonly since: number },
  { fakes }: AfterPress
) {
  return yield* Effect.sync(() => fakes.sentTelegramMessages()).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(pollInterval),
      until: (sent) =>
        sent.slice(since).some((message) => message.text.includes(text)),
    }),
    Effect.timeoutOrElse({
      duration: laterMessageTimeout,
      orElse: () => Effect.fail(new MessageNotShown({ text })),
    })
  );
});

const sinceThePress = (pressedAt: number | undefined) =>
  pressedAt === undefined
    ? []
    : [
        `The message came ${((Date.now() - pressedAt) / 1000).toFixed(1)} s after the press`,
      ];

export const sendAfterPress = Effect.fnUntraced(function* sendAfterPress(
  afterPress: AfterPress
) {
  const {
    messages,
    firstIndex = 0,
    workerUrl,
    secrets,
    ownerId,
    fakes,
    fakeMcp,
  } = afterPress;
  const lines: string[] = [];
  let shown = afterPress.seenMessages ?? fakes.sentTelegramMessages().length;
  let stepStart = shown;
  let pressedAt: number | undefined;
  for (const [position, text] of messages.entries()) {
    const index = firstIndex + position;
    if (text === nightStep) {
      lines.push(
        yield* letNightCome({
          workerUrl,
          operatorToken: secrets.OPERATOR_TOKEN,
          ownerId,
          conversationId: String(sampleTelegramUserId),
        })
      );
      continue;
    }
    if (text.startsWith(siteSwitchPrefix)) {
      const name = yield* decodeSiteSwitch(text.slice(siteSwitchPrefix.length));
      yield* afterPress.turnOnSiteSwitch?.(name) ?? Effect.void;
      lines.push(`The booking site changed: ${name}`);
      continue;
    }
    if (text.startsWith(waitSecondsPrefix)) {
      const seconds = Number(text.slice(waitSecondsPrefix.length));
      const requestsBefore = fakes.modelRequestOwnerTexts().length;
      yield* Effect.sleep(`${seconds} seconds`);
      const sent = fakes.sentTelegramMessages();
      const requests = fakes.modelRequestOwnerTexts().slice(requestsBefore);
      lines.push(
        `Model requests in ${seconds} s: ${requests.length}`,
        ...requests.map((request) => `Model request: ${request}`),
        `Telegram sendMessage calls in ${seconds} s: ${sent.length - shown}`,
        ...sent.slice(shown).map(sentLine)
      );
      shown = sent.length;
      continue;
    }
    if (isLookStep(text)) {
      lines.push(
        ...(yield* runLookStep(text, {
          workerUrl,
          operatorToken: secrets.OPERATOR_TOKEN,
          ownerId,
          modelCalls: fakes.modelCalls,
        }))
      );
      const sent = fakes.sentTelegramMessages();
      lines.push(...sent.slice(shown).map(sentLine));
      shown = sent.length;
      continue;
    }
    if (text.startsWith(waitMessagePrefix)) {
      const sent = yield* waitForMessage(
        { text: text.slice(waitMessagePrefix.length), since: stepStart },
        afterPress
      );
      lines.push(
        ...sent.slice(shown).map(sentLine),
        ...sinceThePress(pressedAt)
      );
      shown = sent.length;
      continue;
    }
    if (text.startsWith(waitEditPrefix)) {
      lines.push(
        ...(yield* waitForEdit(
          Number(text.slice(waitEditPrefix.length)),
          afterPress
        ))
      );
      continue;
    }
    if (text.startsWith(pressFirstPrefix)) {
      pressedAt = Date.now();
      lines.push(
        ...(yield* pressShownButton(
          text.slice(pressFirstPrefix.length),
          index,
          { ...afterPress, onFirstMessage: true }
        ))
      );
      continue;
    }
    if (text.startsWith(pressForMessagePrefix)) {
      lines.push(
        ...(yield* pressShownButton(
          text.slice(pressForMessagePrefix.length),
          index,
          { ...afterPress, answersWith: "message" }
        ))
      );
      shown = fakes.sentTelegramMessages().length;
      continue;
    }
    if (text.startsWith(pressPrefix)) {
      pressedAt = Date.now();
      lines.push(
        ...(yield* pressShownButton(
          text.slice(pressPrefix.length),
          index,
          afterPress
        ))
      );
      continue;
    }
    const sentBefore = fakes.sentTelegramMessages().length;
    stepStart = sentBefore;
    const messageId = firstMessageId + index;
    const fileFields = yield* fileFieldsOf(
      { text, messageId },
      fakes.keepTelegramFile
    );
    yield* sendTelegramUpdate({
      workerUrl,
      webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
      update: {
        updateId: firstUpdateId + index,
        messageId,
        userId: sampleTelegramUserId,
        text,
        fileFields,
      },
    });
    yield* settledDelivery({
      workerUrl: workerUrl.origin,
      token: secrets.OPERATOR_TOKEN,
      ownerId,
      messageId,
      timeout: replyTimeout,
    });
    const sent = fakes.sentTelegramMessages();
    shown = sent.length;
    lines.push(
      `Message after the press: "${text}"`,
      ...sent.slice(sentBefore).map(sentLine),
      mcpCallsLine(fakeMcp)
    );
  }
  return lines;
});

export const sayAfterPress =
  (firstIndex: number, toWorker: Omit<AfterPress, "messages" | "firstIndex">) =>
  (text: string, index: number) =>
    sendAfterPress({
      ...toWorker,
      messages: [text],
      firstIndex: firstIndex + index,
    });
