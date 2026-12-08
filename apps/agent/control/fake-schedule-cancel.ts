import { Option, Schema } from "effect";

export const fakeCancelReminderPrefix = "cancel reminder: ";
export const fakeEditReminderPrefix = "edit reminder: ";

const editSeparator = " => ";

const ListedRemindersSchema = Schema.fromJsonString(
  Schema.Struct({
    schedules: Schema.Array(
      Schema.Struct({
        scheduleId: Schema.String,
        action: Schema.Union([
          Schema.Struct({
            _tag: Schema.Literal("SendText"),
            text: Schema.String,
          }),
          Schema.Struct({
            _tag: Schema.Literal("RunPrompt"),
            prompt: Schema.String,
          }),
        ]),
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

const listCall = toolCall("call-cancel-list-1", "list_schedules", {});

const listedReminder = (toolResult: string, words: string) =>
  decodeListed(toolResult).pipe(
    Option.flatMapNullishOr(({ schedules }) =>
      schedules.find(
        ({ action }) =>
          action._tag === "SendText" && action.text.includes(words)
      )
    )
  );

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
      toolCall("call-edit-1", "change_schedule", {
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
      toolCall("call-cancel-1", "cancel_schedule", { scheduleId }),
  });
};
