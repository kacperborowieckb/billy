import { isDeepStrictEqual } from "node:util";

import { DateTime, Console, Effect, Option } from "effect";

import { argumentsOnDay } from "../../src/billy-page/relative-dates.ts";
import { loggedPeriodOf } from "../../src/routine/routine-period.ts";
import { fakeTwoStepReminderPrefix } from "../fake-schedule.ts";
import type { FakeTelegramMessage } from "../local-fakes.ts";
import { openPageLines } from "../open-page.ts";
import {
  fakeWeekPageName,
  fakeWeekPageRequest,
} from "./fake-week-page-model.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import { callsOf } from "./flow-run.ts";
import type { FlowRun } from "./flow-run.ts";
import { setTimeZone } from "./flow-time-zone.ts";

const warsaw = Option.getOrThrow(DateTime.zoneMakeNamed("Europe/Warsaw"));

const reminderText = "Call Ana";

const thisWeek = Effect.map(DateTime.now, (now) =>
  argumentsOnDay(
    {
      startTime: "{{week | instant}}",
      endTime: "{{week + 1 week | instant}}",
    },
    { today: loggedPeriodOf(now, warsaw), timeZone: warsaw }
  )
);

const openedPage = Effect.fnUntraced(function* openedPage(
  { workerUrl, botToken, telegramUserId, modelCallCount }: FlowRun,
  card: FakeTelegramMessage
) {
  const lines = yield* openPageLines({
    workerUrl,
    botToken,
    telegramUserId,
    sentMessages: () => [card],
    modelCallCount,
    out: undefined,
    share: false,
    documentsInChat: () => [],
  });
  yield* Effect.forEach(lines, (line) => Console.log(line));
  const lineOf = (start: string) =>
    lines.find((line) => line.startsWith(start)) ?? "";
  yield* flowCheck(
    "model calls of an open",
    lines.includes("Model calls that the open made: 0"),
    lines.join("\n")
  );
  return {
    week: lineOf("Current value of week"),
    reminders: lineOf("Current value of reminders"),
  };
});

export const weekPageFlow = Effect.fnUntraced(function* weekPageFlow(
  run: FlowRun
) {
  const { owner, changeTool } = run;
  yield* setTimeZone(run);
  yield* owner.say(`${fakeTwoStepReminderPrefix}${reminderText}`);
  yield* owner.nextMessage("Reminder set");
  const callsBefore = (yield* callsOf(run, "list_events")).length;

  yield* owner.say(fakeWeekPageRequest);
  yield* owner.nextMessage("reply to the week page");
  const card = yield* owner.nextMessage("card of the week page");
  yield* expectText("card of the week page", card, fakeWeekPageName);

  const { week, reminders } = yield* openedPage(run, card);
  yield* flowCheck(
    "calendar of the opened page",
    week.includes("Dentist") && !week.includes("problem"),
    week
  );
  yield* flowCheck(
    "Reminders of the opened page",
    reminders.includes(reminderText),
    reminders
  );
  const reads = (yield* callsOf(run, "list_events")).slice(callsBefore);
  const wanted = yield* thisWeek;
  yield* flowCheck(
    "calendar reads of the page",
    reads.length === 2 &&
      reads.every(({ arguments: args }) => isDeepStrictEqual(args, wanted)),
    `wanted two reads of ${JSON.stringify(wanted)}, the server got ${JSON.stringify(reads)}`
  );
  yield* Console.log(
    `The page and its open read the calendar with ${JSON.stringify(wanted)}.`
  );

  yield* changeTool("list_events");
  const changed = yield* openedPage(run, card);
  yield* flowCheck(
    "calendar with a changed tool",
    changed.week.includes("Dentist") &&
      changed.week.includes(
        "problem: Google Calendar changed how it answers this."
      ),
    changed.week
  );
  yield* flowCheck(
    "Reminders next to a changed tool",
    changed.reminders.includes(reminderText) &&
      !changed.reminders.includes("problem"),
    changed.reminders
  );
  yield* Console.log(
    "The Owner asked for a page about the week. Code froze the calendar read with relative dates, read this week at the making and at the open, and showed the Reminders next to it. After the service changed the tool, the page kept the last events with their time and the reason, and the Reminders stayed current. No open called the model."
  );
});
