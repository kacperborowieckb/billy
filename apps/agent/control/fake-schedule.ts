import { DateTime, Option, Schema } from "effect";

import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";

export const fakeReminderPrefix = "remind: ";

export const fakeLaterReminderPrefix = "remind later: ";

export const fakeCheckedReminderPrefix = "remind with check: ";

export const fakeRepeatingReminderPrefix = "remind daily: ";

export const fakeScheduledTaskPrefix = "task: ";

export const fakeRepeatingScheduledTaskPrefix = "task daily: ";

export const fakeScheduledTaskResultPrefix = "Scheduled task result: ";

export const fakeTwoStepReminderPrefix = "remind in two steps: ";

const farLocalDueTime = "2099-01-01T09:00";

const decodeReminderAction = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ action: Schema.Struct({ text: Schema.String }) })
  )
);

const isResultOfReminder = (toolResult: string, text: string) =>
  Option.exists(
    decodeReminderAction(toolResult),
    ({ action }) => action.text === text
  );

const farScheduleCallOf = (
  words: string,
  action: Readonly<Record<string, string>>
) => ({
  id: `call-two-step-schedule-${words.replaceAll(" ", "-")}`,
  type: "function",
  function: {
    name: schedulesToolName,
    arguments: JSON.stringify({
      op: "set",
      action,
      localDueTime: farLocalDueTime,
    }),
  },
});

const reminderCallOf = (text: string) =>
  farScheduleCallOf(text, { _tag: "SendText", text });

const scheduledTaskCallOf = (prompt: string) =>
  farScheduleCallOf(prompt, { _tag: "RunPrompt", prompt });

const fakeTwoStepReminderMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  const [first = "", ...later] = new Set(
    ownerText.slice(fakeTwoStepReminderPrefix.length).split("; ")
  );
  const endsWithText =
    toolResult !== undefined &&
    (later.length === 0 || !isResultOfReminder(toolResult, first));
  if (endsWithText) {
    return { role: "assistant", content: `Reminder result: ${toolResult}` };
  }
  return {
    role: "assistant",
    content: null,
    tool_calls:
      toolResult === undefined
        ? [reminderCallOf(first)]
        : later.map(scheduledTaskCallOf),
  };
};

const prefixes = [
  fakeReminderPrefix,
  fakeLaterReminderPrefix,
  fakeCheckedReminderPrefix,
  fakeRepeatingReminderPrefix,
  fakeScheduledTaskPrefix,
  fakeRepeatingScheduledTaskPrefix,
] as const;

export const isFakeScheduleRequest = (ownerText: string) =>
  [...prefixes, fakeTwoStepReminderPrefix].some((prefix) =>
    ownerText.startsWith(prefix)
  );

export const fakeScheduledTaskMessage = (prompt: string) => ({
  role: "assistant",
  content: `${fakeScheduledTaskResultPrefix}${prompt}`,
});

const SetReminderResultSchema = Schema.fromJsonString(
  Schema.Struct({ due: Schema.String, timeZone: Schema.String })
);

const decodeSetReminderResult = Schema.decodeUnknownOption(
  SetReminderResultSchema
);

const currentLocalTime =
  /Current local time of the Owner: \S+ (?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2}), (?<hour>\d{2}):(?<minute>\d{2})/u;

const twoDigits = (value: number) => String(value).padStart(2, "0");

export const nextLocalMinute = (systemText: string, minutes = 1) =>
  Option.fromNullishOr(currentLocalTime.exec(systemText)?.groups).pipe(
    Option.map(({ year, month, day, hour, minute }) => {
      const next = DateTime.toParts(
        DateTime.add(
          DateTime.makeUnsafe({
            year: Number(year),
            month: Number(month),
            day: Number(day),
            hour: Number(hour),
            minute: Number(minute),
          }),
          { minutes }
        )
      );
      return `${next.year}-${twoDigits(next.month)}-${twoDigits(next.day)}T${twoDigits(next.hour)}:${twoDigits(next.minute)}`;
    })
  );

const secondsToLeaveForCheck = 30;

const minutesToDueOf = (prefix: string) =>
  prefix === fakeCheckedReminderPrefix &&
  DateTime.toPartsUtc(DateTime.nowUnsafe()).second > 60 - secondsToLeaveForCheck
    ? 2
    : 1;

const localDueTimeOf = (prefix: string, systemText: string) =>
  prefix === fakeLaterReminderPrefix
    ? farLocalDueTime
    : Option.getOrElse(
        nextLocalMinute(systemText, minutesToDueOf(prefix)),
        () => ""
      );

const actionOf = (ownerText: string, prefix: string) => {
  const words = ownerText.slice(prefix.length);
  return fakeScheduledTaskPrefixes.has(prefix)
    ? { _tag: "RunPrompt", prompt: words }
    : { _tag: "SendText", text: words };
};

const fakeScheduledTaskPrefixes: ReadonlySet<string> = new Set([
  fakeScheduledTaskPrefix,
  fakeRepeatingScheduledTaskPrefix,
]);

const repeatingPrefixes: ReadonlySet<string> = new Set([
  fakeRepeatingReminderPrefix,
  fakeRepeatingScheduledTaskPrefix,
]);

export const fakeScheduleMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (ownerText.startsWith(fakeTwoStepReminderPrefix)) {
    return fakeTwoStepReminderMessage(ownerText, toolResult);
  }
  const prefix = prefixes.find((candidate) => ownerText.startsWith(candidate));
  if (prefix === undefined) {
    return { role: "assistant", content: ownerText };
  }
  const isTask = fakeScheduledTaskPrefixes.has(prefix);
  if (toolResult === undefined) {
    const localDueTime = localDueTimeOf(prefix, systemText);
    const action = actionOf(ownerText, prefix);
    return {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call-reminder-1",
          type: "function",
          function: {
            name: schedulesToolName,
            arguments: JSON.stringify(
              repeatingPrefixes.has(prefix)
                ? {
                    op: "set",
                    action,
                    repeat: { _tag: "Daily", time: localDueTime.slice(-5) },
                  }
                : { op: "set", action, localDueTime }
            ),
          },
        },
      ],
    };
  }
  const set = decodeSetReminderResult(toolResult);
  const noun = isTask ? "Scheduled task" : "Reminder";
  return {
    role: "assistant",
    content: Option.isSome(set)
      ? `${noun} set for ${set.value.due} (${set.value.timeZone})`
      : `Sorry, I could not set that ${noun}.`,
  };
};
