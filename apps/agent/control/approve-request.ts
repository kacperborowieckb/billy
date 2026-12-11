import { Data, Effect, Option, Schedule } from "effect";
import type { Duration } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { FakeTelegramEdit } from "./fake-telegram-buttons.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { pressTelegramButton } from "./telegram-update.ts";
import { waitUntilQuiet } from "./wait-until-quiet.ts";

const scheduledRequestTimeout = "100 seconds";
const answerTimeout = "30 seconds";
const quietAfterPressMillis = defaultBehaviorConfig.typingRepeatMillis + 1000;
const workAfterPressLimitMillis = 60_000;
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

const sentAfterPressLines = (
  label: string,
  answers: readonly FakeTelegramMessage[]
) =>
  answers.length === 0
    ? [`Telegram sendMessage after [${label}]: none`]
    : answers.map(
        ({ text }) => `Telegram sendMessage after [${label}]: "${text}"`
      );

const callsText = (calls: readonly string[]) =>
  calls.length === 0 ? "none" : calls.join(", ");

export interface ApproveRequest {
  readonly workerUrl: URL;
  readonly webhookSecret: string;
  readonly telegramUserId: number;
  readonly sentMessages: () => readonly FakeTelegramMessage[];
  readonly mcpCalls: () => readonly string[];
  readonly edits: () => readonly FakeTelegramEdit[];
  readonly chatActions: () => readonly unknown[];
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
    chatActions,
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
    const button = buttonToPress(request);
    const label = button?.text ?? "";
    const sentBefore = sentMessages().length;
    const editsBefore = edits().length;
    const textBefore = textBeforeButtonsOf(sentMessages(), request);
    const lines = [
      ...(textBefore === undefined
        ? []
        : [`Telegram message before the buttons: "${textBefore.text}"`]),
      `Telegram message with buttons: "${request.text}" ${(request.buttons ?? []).map(({ text }) => `[${text}]`).join(" ")}`,
      `Fake MCP server tool calls before [${label}]: ${callsText(mcpCalls())}`,
    ];
    yield* pressTelegramButton({
      workerUrl,
      webhookSecret,
      press: {
        updateId: pressUpdateId,
        userId: telegramUserId,
        messageId: request.messageId ?? 0,
        data: button?.callback_data ?? "",
      },
    });
    const edit = yield* eventually({
      step: `the message edit after [${label}]`,
      timeout: answerTimeout,
      read: () => edits()[editsBefore],
    });
    const workEnded = yield* waitUntilQuiet({
      count: () =>
        sentMessages().length + edits().length + chatActions().length,
      quietMillis: quietAfterPressMillis,
      limitMillis: workAfterPressLimitMillis,
    });
    if (!workEnded) {
      return yield* new ApprovalMissing({
        step: `the end of the work after [${label}]`,
      });
    }
    return [
      ...lines,
      `Telegram editMessageText after [${label}]: "${edit.text}"`,
      ...sentAfterPressLines(label, sentMessages().slice(sentBefore)),
      `Fake MCP server tool calls after [${label}]: ${callsText(mcpCalls())}`,
    ];
  }
);
