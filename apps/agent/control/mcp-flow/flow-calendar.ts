import { isDeepStrictEqual } from "node:util";

import { Console, Effect } from "effect";

import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import {
  fakeCalendarCreatePrefix,
  fakeCalendarDeletePrefix,
  fakeCalendarReadPrefix,
} from "./fake-calendar-model.ts";
import { fakeCalendarEventIds, fakeCalendarTeamId } from "./fake-calendar.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import { callsOf } from "./flow-run.ts";
import type { FlowRun } from "./flow-run.ts";

const { planning } = fakeCalendarEventIds;
const unknownEventId = "evt-unknown";

const approvalRequestOf = Effect.fnUntraced(function* approvalRequestOf(
  { owner }: FlowRun,
  say: string,
  line: string
) {
  yield* owner.say(say);
  yield* owner.nextMessage("calendar reply");
  const approval = yield* owner.nextMessage("calendar Approval request");
  yield* expectText("calendar Approval request", approval, line);
  return approval;
});

const rejectedDelete = Effect.fnUntraced(function* rejectedDelete(
  run: FlowRun,
  eventId: string,
  line: string
) {
  const { owner } = run;
  const approval = yield* approvalRequestOf(
    run,
    `${fakeCalendarDeletePrefix}${eventId}`,
    line
  );
  yield* owner.press(approval, "Reject");
  yield* expectText(
    "Reject of the calendar delete",
    yield* owner.nextEdit("Reject of the calendar delete"),
    "Rejected"
  );
});

const rejectedCreate = Effect.fnUntraced(function* rejectedCreate(
  run: FlowRun,
  title: string,
  line: string
) {
  const { owner } = run;
  const approval = yield* approvalRequestOf(
    run,
    `${fakeCalendarCreatePrefix}${title}`,
    line
  );
  yield* owner.press(approval, "Reject");
  yield* expectText(
    "Reject of the calendar create",
    yield* owner.nextEdit("Reject of the calendar create"),
    "Rejected"
  );
});

const approvedCalendarRead = Effect.fnUntraced(function* approvedCalendarRead(
  run: FlowRun
) {
  const { owner } = run;
  const approval = yield* approvalRequestOf(
    run,
    `${fakeCalendarReadPrefix}${planning}`,
    calendarCatalogEntry.displayName
  );
  yield* owner.press(approval, "Approve");
  yield* owner.nextEdit("Approve of the calendar read");
  yield* owner.nextMessage("answer after the calendar read");
});

const expectCalendarCalls = Effect.fnUntraced(function* expectCalendarCalls(
  run: FlowRun,
  readEventIds: readonly string[]
) {
  const reads = yield* callsOf(run, "get_event");
  const deletes = yield* callsOf(run, "delete_event");
  yield* flowCheck(
    "calendar calls",
    deletes.length === 0 &&
      isDeepStrictEqual(
        reads.map((read) => read.arguments),
        readEventIds.map((eventId) => ({
          eventId,
          calendarId: fakeCalendarTeamId,
        }))
      ),
    `the server got ${JSON.stringify([...reads, ...deletes])}`
  );
});

export const calendarLinesNameTheEvent = Effect.fnUntraced(
  function* calendarLinesNameTheEvent(run: FlowRun) {
    const { displayName } = calendarCatalogEntry;
    const lineOf = (eventId: string) =>
      `${displayName}: delete "${eventId}" on "${fakeCalendarTeamId}"`;
    const unreadLineOf = (eventId: string) =>
      `${lineOf(eventId)} (code could not read the event name)`;

    yield* rejectedDelete(run, planning, unreadLineOf(planning));
    yield* expectCalendarCalls(run, []);
    yield* Console.log(
      "The Conversation holds Notion text and no calendar text, so code read nothing."
    );

    yield* approvedCalendarRead(run);
    yield* rejectedDelete(
      run,
      planning,
      `${displayName}: delete "Team planning, Fri 4 Dec" on "${fakeCalendarTeamId}" (name and time from ${displayName})`
    );
    yield* rejectedDelete(run, unknownEventId, unreadLineOf(unknownEventId));
    yield* expectCalendarCalls(run, [planning, planning, unknownEventId]);
    yield* rejectedCreate(
      run,
      "Gym",
      `${displayName}: create "Gym" Thu 3 Dec 08:00-10:00 on "${fakeCalendarTeamId}", guests "ana@example.com"`
    );
    yield* Console.log(
      "A create shows its Short line: short words and the time as the input has it."
    );
    yield* Console.log(
      "Code read each event on the calendar of the call, and the fake calendar server deleted nothing."
    );
  }
);
