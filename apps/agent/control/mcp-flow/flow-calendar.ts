import { isDeepStrictEqual } from "node:util";

import type { ServerFrame } from "@repo/contracts/device-socket";
import { Console, Effect, Schema } from "effect";

import { unknownLinesNotice } from "../../src/approval/line-selection.ts";
import { editOf, itemLine, newestApprovalsItem } from "../device-approval.ts";
import { pairedSocket } from "../device-chat.ts";
import { newClientMessageId } from "../device-socket-client.ts";
import type { DeviceSocket } from "../device-socket-client.ts";
import { fakeUndoRequest } from "../fake-undo.ts";
import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import {
  fakeCalendarAddPrefix,
  fakeCalendarBatchEvents,
  fakeCalendarBatchMessage,
  fakeCalendarCreatePrefix,
  fakeCalendarDeletePrefix,
  fakeCalendarReadPrefix,
} from "./fake-calendar-model.ts";
import {
  fakeCalendarCreatedId,
  fakeCalendarEventIds,
  fakeCalendarTeamId,
} from "./fake-calendar.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import { callsOf } from "./flow-run.ts";
import type { FlowRun } from "./flow-run.ts";

const { planning } = fakeCalendarEventIds;
const unknownEventId = "evt-unknown";

export const approvalRequestOf = Effect.fnUntraced(function* approvalRequestOf(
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
  yield* owner.reject(approval, "Reject of the calendar delete");
});

export const rejectedCreate = Effect.fnUntraced(function* rejectedCreate(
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
  yield* owner.reject(approval, "Reject of the calendar create");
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

const addedEventTitle = "Swim";

export const calendarAddIsUndone = Effect.fnUntraced(
  function* calendarAddIsUndone(run: FlowRun) {
    const { owner } = run;
    yield* owner.say(`${fakeCalendarAddPrefix}${addedEventTitle}`);
    const added = yield* owner.nextMessage("calendar add reply");
    yield* expectText(
      "calendar add",
      added,
      `Done: change in ${calendarCatalogEntry.displayName}`
    );
    yield* owner.say(fakeUndoRequest);
    yield* owner.nextMessage("reply to the calendar undo");
    const approval = yield* owner.nextMessage("calendar undo Approval request");
    yield* owner.press(approval, "Approve");
    yield* expectText(
      "calendar undo",
      yield* owner.nextEdit("Approve of the calendar undo"),
      "Approved, done"
    );
    yield* owner.nextMessage("answer after the calendar undo");
    const deletes = yield* callsOf(run, "delete_event");
    const deleted = {
      eventId: fakeCalendarCreatedId(addedEventTitle),
      calendarId: fakeCalendarTeamId,
    };
    yield* flowCheck(
      "calendar undo call",
      isDeepStrictEqual(
        deletes.map((call) => call.arguments),
        [deleted, deleted]
      ),
      `the server got ${JSON.stringify(deletes)}`
    );
    yield* Console.log(
      "The undo deleted the event with the id of the create result, on the calendar of the create: one call got the confirm question, and the retry answered it with the declared value."
    );
  }
);

const calendarBatchApprovedWhole = Effect.fnUntraced(
  function* calendarBatchApprovedWhole(run: FlowRun) {
    const { owner } = run;
    yield* owner.say(fakeCalendarBatchMessage);
    yield* owner.nextMessage("calendar reply");
    const batch = yield* owner.nextMessage("calendar Batch");
    yield* expectText("calendar Batch", batch, "These wait for your Approval:");
    yield* expectText(
      "calendar Batch",
      batch,
      `\n${calendarCatalogEntry.displayName} · Thu 3 Dec\n1. `
    );
    yield* flowCheck(
      "calendar Batch header",
      batch.text.split(calendarCatalogEntry.displayName).length === 2,
      "the Connection name shows more than once"
    );
    for (const [
      index,
      { summary, startTime, endTime },
    ] of fakeCalendarBatchEvents.entries()) {
      yield* expectText(
        "calendar Batch",
        batch,
        `${index + 1}. create "${summary}" ${startTime}-${endTime}`
      );
    }
    const labels = (batch.buttons ?? []).map(({ text }) => text);
    yield* flowCheck(
      "calendar Batch buttons",
      isDeepStrictEqual(labels, [
        "Approve all",
        "Choose",
        "Reject all",
        "Details",
      ]),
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
        `${index + 1}. Done: create "${summary}"`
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
      "The five calls on one date stand under one header with the date once. One tap ran them in order, each line shows its state, the header stays, and Billy sent one reply."
    );
  }
);

const createdEventNames = Effect.fnUntraced(function* createdEventNames(
  run: FlowRun
) {
  return (yield* callsOf(run, "create_event"))
    .filter(({ arguments: args }) => isNewEvent(args))
    .map(({ arguments: args }) => (args as { summary: string }).summary);
});

const calendarChosenLines = Effect.fnUntraced(function* calendarChosenLines(
  run: FlowRun
) {
  const { owner } = run;
  const before = yield* createdEventNames(run);
  yield* owner.say(fakeCalendarBatchMessage);
  yield* owner.nextMessage("calendar reply");
  const batch = yield* owner.nextMessage("calendar Batch");
  yield* owner.press(batch, "Choose");
  const everyLine = yield* owner.nextKeyboard("Choose");
  yield* owner.press(everyLine, "✓ 2");
  const withoutSecond = yield* owner.nextKeyboard("untick line 2");
  yield* owner.press(withoutSecond, "✓ 4");
  const threeLines = yield* owner.nextKeyboard("untick line 4");
  yield* owner.press(threeLines, "Run 3");
  const edit = yield* owner.nextEdit("Run 3 of the calendar Batch");
  yield* expectText("calendar selection", edit, "Approved 3 of 5, done");
  yield* expectText("calendar selection", edit, "2. Skipped: ");
  yield* owner.nextMessage("one reply after the selection");
  const chosen = fakeCalendarBatchEvents
    .filter((_, index) => index !== 1 && index !== 3)
    .map(({ summary }) => summary);
  const created = (yield* createdEventNames(run)).slice(before.length);
  yield* flowCheck(
    "calendar selection calls",
    isDeepStrictEqual(created, chosen),
    `the server got ${JSON.stringify(created)}`
  );
  yield* Console.log(
    "The Owner unticked two lines. Code ran the other three in order and the two lines show Skipped."
  );
});

const pressInApp = Effect.fnUntraced(function* pressInApp(
  socket: DeviceSocket,
  item: { readonly itemId: string; readonly pendingApprovalId: string },
  selection: readonly number[]
) {
  const pressId = yield* newClientMessageId;
  const after = socket.frames.length;
  socket.send({
    _tag: "PressApproval",
    pressId,
    ...item,
    answer: "approve",
    selection,
  });
  yield* Console.log(
    `App PressApproval approve, selection ${JSON.stringify(selection)}`
  );
  return yield* socket.frameAfter(
    after,
    "PressAnswered",
    (frame): frame is Extract<ServerFrame, { _tag: "PressAnswered" }> =>
      frame._tag === "PressAnswered" && frame.pressId === pressId
  );
});

const calendarChosenInApp = Effect.fnUntraced(function* calendarChosenInApp(
  run: FlowRun
) {
  const { owner } = run;
  const before = yield* createdEventNames(run);
  yield* owner.say(fakeCalendarBatchMessage);
  yield* owner.nextMessage("calendar reply");
  yield* owner.nextMessage("calendar Batch");
  const { socket } = yield* pairedSocket(run.device);
  const card = yield* newestApprovalsItem(socket);
  const [approval] = card.approvals;
  yield* flowCheck(
    "app Batch card",
    approval?.batchLines?.length === fakeCalendarBatchEvents.length,
    `the card is ${JSON.stringify(approval)}`
  );
  yield* Console.log(`App card:${itemLine(card).slice(1)}`);
  const item = {
    itemId: card.itemId,
    pendingApprovalId: approval?.pendingApprovalId ?? "",
  };

  const refused = yield* pressInApp(socket, item, [
    0,
    fakeCalendarBatchEvents.length,
  ]);
  yield* Console.log(`App notice: ${refused.notice}`);
  yield* flowCheck(
    "app selection outside the Batch",
    refused.notice === unknownLinesNotice &&
      (yield* createdEventNames(run)).length === before.length,
    `the notice is ${refused.notice}`
  );

  yield* pressInApp(socket, item, [0, 2, 3]);
  const telegramEdit = yield* owner.nextEdit("the app selection in Telegram");
  yield* expectText("app selection", telegramEdit, "Approved 3 of 5");
  yield* expectText("app selection", telegramEdit, "2. Skipped: ");
  const appEdit = yield* editOf(socket, card);
  const appLine = itemLine(appEdit);
  yield* Console.log(`App card edit:${appLine.slice(1)}`);
  yield* flowCheck(
    "app selection in the app",
    appLine.includes("2. Skipped: "),
    appLine
  );
  const chosen = fakeCalendarBatchEvents
    .filter((_, index) => index === 0 || index === 2 || index === 3)
    .map(({ summary }) => summary);
  const created = (yield* createdEventNames(run)).slice(before.length);
  yield* flowCheck(
    "app selection calls",
    isDeepStrictEqual(created, chosen),
    `the server got ${JSON.stringify(created)}`
  );
  yield* Console.log(
    "The app ran three ticked lines once, and both cards show Skipped."
  );
}, Effect.scoped);

export const calendarBatch = Effect.fnUntraced(function* calendarBatch(
  run: FlowRun
) {
  yield* calendarBatchApprovedWhole(run);
  yield* Console.log("\n== 15c. The Owner chooses the lines of a Batch");
  yield* calendarChosenLines(run);
  yield* Console.log("\n== 15d. The Owner chooses the lines in the app");
  yield* calendarChosenInApp(run);
});

const isNewEvent = Schema.is(
  Schema.Struct({
    summary: Schema.Literals(
      fakeCalendarBatchEvents.map(({ summary }) => summary)
    ),
  })
);
