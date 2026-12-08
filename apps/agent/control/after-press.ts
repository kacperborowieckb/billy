import { Data, Effect, Schedule } from "effect";

import { settledDelivery } from "./delivery.ts";
import { EditNotShown } from "./edit-not-shown.ts";
import type { FakeTelegramEdit } from "./fake-telegram-buttons.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { pressTelegramButton, sendTelegramUpdate } from "./telegram-update.ts";

export const sampleTelegramUserId = 424_242;

const firstUpdateId = 2_000_000;
const firstMessageId = 2000;
const replyTimeout = "30 seconds";
const pollInterval = "100 millis";
const pressPrefix = "press: ";
const waitEditPrefix = "wait-edit: ";

export class PressNotShown extends Data.TaggedError("PressNotShown")<{
  readonly label: string;
}> {
  override get message() {
    return `No message edit followed a press of the button "${this.label}"`;
  }
}

export interface AfterPress {
  readonly messages: readonly string[];
  readonly workerUrl: URL;
  readonly secrets: {
    readonly TELEGRAM_WEBHOOK_SECRET: string;
    readonly OPERATOR_TOKEN: string;
  };
  readonly ownerId: string;
  readonly fakes: {
    readonly sentTelegramMessages: () => readonly FakeTelegramMessage[];
    readonly edits: () => readonly FakeTelegramEdit[];
  };
  readonly fakeMcp: { readonly calls: () => readonly string[] } | undefined;
}

const sentLine = ({ text, buttons = [] }: FakeTelegramMessage) =>
  `Telegram sendMessage: "${text}"${buttons.map((button) => ` [${button.text}]`).join("")}`;

const pressShownButton = Effect.fnUntraced(function* pressShownButton(
  label: string,
  index: number,
  { workerUrl, secrets, fakes }: AfterPress
) {
  const message = fakes
    .sentTelegramMessages()
    .findLast(({ buttons = [] }) => buttons.some(({ text }) => text === label));
  const button = message?.buttons?.find(({ text }) => text === label);
  const editsBefore = fakes.edits().length;
  if (message === undefined || button === undefined) {
    return yield* new PressNotShown({ label });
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
  const edit = yield* Effect.sync(() => fakes.edits()[editsBefore]).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(pollInterval),
      until: (found) => found !== undefined,
    }),
    Effect.timeout(replyTimeout)
  );
  return [`Press of [${label}]`, `Telegram editMessageText: "${edit?.text}"`];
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

export const sendAfterPress = Effect.fnUntraced(function* sendAfterPress(
  afterPress: AfterPress
) {
  const { messages, workerUrl, secrets, ownerId, fakes, fakeMcp } = afterPress;
  const lines: string[] = [];
  for (const [index, text] of messages.entries()) {
    if (text.startsWith(waitEditPrefix)) {
      lines.push(
        ...(yield* waitForEdit(
          Number(text.slice(waitEditPrefix.length)),
          afterPress
        ))
      );
      continue;
    }
    if (text.startsWith(pressPrefix)) {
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
    const messageId = firstMessageId + index;
    yield* sendTelegramUpdate({
      workerUrl,
      webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
      update: {
        updateId: firstUpdateId + index,
        messageId,
        userId: sampleTelegramUserId,
        text,
      },
    });
    yield* settledDelivery({
      workerUrl: workerUrl.origin,
      token: secrets.OPERATOR_TOKEN,
      ownerId,
      messageId,
      timeout: replyTimeout,
    });
    lines.push(
      `Message after the press: "${text}"`,
      ...fakes.sentTelegramMessages().slice(sentBefore).map(sentLine),
      mcpCallsLine(fakeMcp)
    );
  }
  return lines;
});
