import { Data, Effect, Option, Schedule } from "effect";
import type { Duration } from "effect";

import type { FakeTelegramEdit } from "./fake-telegram-buttons.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { pressTelegramButton } from "./telegram-update.ts";

const scheduledRequestTimeout = "100 seconds";
const answerTimeout = "30 seconds";
const pollInterval = "100 millis";
const pressUpdateId = 1_000_000;
const allowingPressData = /^(?:approve|choose0):/u;

export class ApprovalMissing extends Data.TaggedError("ApprovalMissing")<{
  readonly step: string;
}> {
  override get message() {
    return `Nothing arrived in time: ${this.step}`;
  }
}

interface AwaitedValue<Value> {
  readonly step: string;
  readonly timeout: Duration.Input;
  readonly read: () => Value | undefined;
}

const eventually = <Value>({ step, timeout, read }: AwaitedValue<Value>) =>
  Effect.sync(read).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(pollInterval),
      until: (value) => value !== undefined,
    }),
    Effect.timeoutOption(timeout),
    Effect.flatMap((found) =>
      Option.isSome(found) && found.value !== undefined
        ? Effect.succeed(found.value)
        : Effect.fail(new ApprovalMissing({ step }))
    )
  );

const buttonToPressOf =
  (choiceLabel: string | undefined) => (message: FakeTelegramMessage) =>
    message.buttons?.find(({ text, callback_data: data }) =>
      choiceLabel === undefined
        ? allowingPressData.test(data ?? "")
        : text === choiceLabel
    );

const textBeforeButtonsOf = (
  messages: readonly FakeTelegramMessage[],
  pressed: FakeTelegramMessage
) => {
  const before = messages.slice(0, messages.indexOf(pressed));
  return before.findLast(({ buttons }) => (buttons ?? []).length === 0);
};

const callsText = (calls: readonly string[]) =>
  calls.length === 0 ? "none" : calls.join(", ");

export interface ApproveRequest {
  readonly workerUrl: URL;
  readonly webhookSecret: string;
  readonly telegramUserId: number;
  readonly sentMessages: () => readonly FakeTelegramMessage[];
  readonly mcpCalls: () => readonly string[];
  readonly edits: () => readonly FakeTelegramEdit[];
  readonly choiceLabel?: string | undefined;
}

export const approveNewestRequest = Effect.fnUntraced(
  function* approveNewestRequest({
    workerUrl,
    webhookSecret,
    telegramUserId,
    sentMessages,
    mcpCalls,
    edits,
    choiceLabel,
  }: ApproveRequest) {
    const buttonToPress = buttonToPressOf(choiceLabel);
    const request = yield* eventually({
      step: "a message with an Approve button or a Choice",
      timeout: scheduledRequestTimeout,
      read: () =>
        sentMessages().findLast(
          (message) => buttonToPress(message) !== undefined
        ),
    });
    const sentBefore = sentMessages().length;
    const editsBefore = edits().length;
    const textBefore = textBeforeButtonsOf(sentMessages(), request);
    const lines = [
      ...(textBefore === undefined
        ? []
        : [`Telegram message before the buttons: "${textBefore.text}"`]),
      `Telegram message with buttons: "${request.text}" ${(request.buttons ?? []).map(({ text }) => `[${text}]`).join(" ")}`,
      `Fake MCP server tool calls before Approve: ${callsText(mcpCalls())}`,
    ];
    const pressedData = buttonToPress(request)?.callback_data ?? "";
    yield* pressTelegramButton({
      workerUrl,
      webhookSecret,
      press: {
        updateId: pressUpdateId,
        userId: telegramUserId,
        messageId: request.messageId ?? 0,
        data: pressedData,
      },
    });
    const pressesUndo = pressedData.startsWith("undo:");
    const answer = pressesUndo
      ? undefined
      : yield* eventually({
          step: "the answer after Approve",
          timeout: answerTimeout,
          read: () => sentMessages()[sentBefore],
        });
    const edit = yield* eventually({
      step: "the message edit after Approve",
      timeout: answerTimeout,
      read: () => edits()[editsBefore],
    });
    return [
      ...lines,
      `Telegram editMessageText after Approve: "${edit.text}"`,
      ...(answer === undefined
        ? []
        : [`Telegram sendMessage after Approve: "${answer.text}"`]),
      `Fake MCP server tool calls after Approve: ${callsText(mcpCalls())}`,
    ];
  }
);
