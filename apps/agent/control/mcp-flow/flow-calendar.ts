import { isDeepStrictEqual } from "node:util";

import { Console, Effect } from "effect";

import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import {
  fakeCalendarBatchEvents,
  fakeCalendarBatchMessage,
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

export const calendarBatch = Effect.fnUntraced(function* calendarBatch(
  run: FlowRun
) {
  const { owner } = run;
  yield* owner.say(fakeCalendarBatchMessage);
  yield* owner.nextMessage("calendar reply");
  const batch = yield* owner.nextMessage("calendar Batch");
  yield* expectText("calendar Batch", batch, "These wait for your Approval:");
  for (const [index, { summary }] of fakeCalendarBatchEvents.entries()) {
    yield* expectText(
      "calendar Batch",
      batch,
      `${index + 1}. ${calendarCatalogEntry.displayName}: create "${summary}"`
    );
  }
  const labels = (batch.buttons ?? []).map(({ text }) => text);
  yield* flowCheck(
    "calendar Batch buttons",
    isDeepStrictEqual(labels, ["Approve all", "Reject all", "Details"]),
    `the buttons are ${JSON.stringify(labels)}`
  );
  const before = yield* callsOf(run, "create_event");
  yield* flowCheck(
    "calendar Batch before the tap",
    before.every(({ arguments: args }) => !isNewEvent(args)),
    "the server got a create call before the tap"
  );

  yield* owner.press(batch, "Approve all");
  const edit = yield* owner.nextEdit("Approve all of the calendar Batch");
  for (const [index, { summary }] of fakeCalendarBatchEvents.entries()) {
    yield* expectText(
      "calendar Batch states",
      edit,
      `${index + 1}. Done: ${calendarCatalogEntry.displayName}: create "${summary}"`
    );
  }
  yield* owner.nextMessage("one reply after the calendar Batch");
  const created = (yield* callsOf(run, "create_event")).filter(
    ({ arguments: args }) => isNewEvent(args)
  );
  yield* flowCheck(
    "calendar Batch calls",
    isDeepStrictEqual(
      created.map(
        ({ arguments: args }) => (args as { summary?: string }).summary
      ),
      fakeCalendarBatchEvents.map(({ summary }) => summary)
    ),
    `the server got ${JSON.stringify(created)}`
  );
  yield* Console.log(
    "One tap ran the five calls in order, each line shows its state, and Billy sent one reply."
  );
});

const isNewEvent = (args: unknown) =>
  typeof args === "object" &&
  args !== null &&
  "summary" in args &&
  fakeCalendarBatchEvents.some(({ summary }) => summary === args.summary);
