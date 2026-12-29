import { Option, Schema } from "effect";

import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";

const fakeCancelReminderPrefix = "cancel reminder: ";
const fakeCancelRemindersPrefix = "cancel reminders: ";
export const fakeEditReminderPrefix = "edit reminder: ";

const editSeparator = " => ";

const ListedRemindersSchema = Schema.fromJsonString(
  Schema.Struct({
    schedules: Schema.Array(
      Schema.Struct({
        scheduleId: Schema.String,
        action: Schema.Struct({
          _tag: Schema.String,
          text: Schema.optionalKey(Schema.String),
        }),
      })
    ),
  })
);

const CancelledReminderSchema = Schema.fromJsonString(
  Schema.Struct({
    action: Schema.Struct({ text: Schema.String }),
    state: Schema.Literal("cancelled"),
  })
);

const CancelledRemindersSchema = Schema.fromJsonString(
  Schema.Struct({ cancelledCount: Schema.Int })
);

const decodeCancelledSet = Schema.decodeUnknownOption(CancelledRemindersSchema);
const decodeListed = Schema.decodeUnknownOption(ListedRemindersSchema);
const decodeCancelled = Schema.decodeUnknownOption(CancelledReminderSchema);

const ChangedReminderSchema = Schema.fromJsonString(
  Schema.Struct({
    action: Schema.Struct({ text: Schema.String }),
    timeZone: Schema.String,
  })
);

const decodeChanged = Schema.decodeUnknownOption(ChangedReminderSchema);

const toolCall = (id: string, name: string, input: unknown) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const listCall = toolCall("call-cancel-list-1", schedulesToolName, {
  op: "list",
});

const listedReminders = (toolResult: string, words: string) =>
  Option.match(decodeListed(toolResult), {
    onNone: () => [],
    onSome: ({ schedules }) =>
      schedules.filter(
        ({ action }) =>
          action._tag === "SendText" && action.text?.includes(words) === true
      ),
  });

const listedReminder = (toolResult: string, words: string) =>
  Option.fromUndefinedOr(listedReminders(toolResult, words)[0]);

const noReminder = (words: string) => ({
  role: "assistant",
  content: `No Reminder matches: ${words}`,
});

export const fakeEditReminderMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  const [words = "", text = ""] = ownerText
    .slice(fakeEditReminderPrefix.length)
    .split(editSeparator);
  if (toolResult === undefined) {
    return listCall;
  }
  const changed = decodeChanged(toolResult);
  if (Option.isSome(changed)) {
    return {
      role: "assistant",
      content: `Changed Reminder: ${changed.value.action.text}`,
    };
  }
  return Option.match(listedReminder(toolResult, words), {
    onNone: () => noReminder(words),
    onSome: ({ scheduleId }) =>
      toolCall("call-edit-1", schedulesToolName, {
        op: "change",
        scheduleId,
        action: { _tag: "SendText", text },
      }),
  });
};

export const fakeCancelReminderMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  const words = ownerText.slice(fakeCancelReminderPrefix.length);
  if (toolResult === undefined) {
    return listCall;
  }
  const cancelled = decodeCancelled(toolResult);
  if (Option.isSome(cancelled)) {
    return {
      role: "assistant",
      content: `Cancelled Reminder: ${cancelled.value.action.text}`,
    };
  }
  return Option.match(listedReminder(toolResult, words), {
    onNone: () => noReminder(words),
    onSome: ({ scheduleId }) =>
      toolCall("call-cancel-1", schedulesToolName, {
        op: "cancel",
        scheduleId,
      }),
  });
};

export const fakeCancelRemindersMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  const words = ownerText.slice(fakeCancelRemindersPrefix.length);
  if (toolResult === undefined) {
    return listCall;
  }
  const cancelled = decodeCancelledSet(toolResult);
  if (Option.isSome(cancelled)) {
    return {
      role: "assistant",
      content: `Cancelled Reminders: ${cancelled.value.cancelledCount}`,
    };
  }
  const reminders = listedReminders(toolResult, words);
  return reminders.length === 0
    ? noReminder(words)
    : toolCall("call-cancel-set-1", schedulesToolName, {
        op: "cancel",
        scheduleIds: reminders.map(({ scheduleId }) => scheduleId),
      });
};

export const isFakeCancel = (ownerText: string) =>
  ownerText.startsWith(fakeCancelReminderPrefix) ||
  ownerText.startsWith(fakeCancelRemindersPrefix);

export const fakeCancelMessage = (
  ownerText: string,
  toolResult: string | undefined
) =>
  ownerText.startsWith(fakeCancelRemindersPrefix)
    ? fakeCancelRemindersMessage(ownerText, toolResult)
    : fakeCancelReminderMessage(ownerText, toolResult);
