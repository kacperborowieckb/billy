import { Console, Effect } from "effect";

import { fakeKeepPrefix } from "../fake-keep.ts";
import { fakeScheduledTaskPrefix } from "../fake-schedule.ts";
import { fakeZonePrefix } from "../fake-time-zone.ts";
import {
  fakeCalendarAllowMessage,
  fakeCalendarCreatePrefix,
  fakeCalendarStoredScriptPrefix,
  fakeCalendarWatchPrefix,
} from "./fake-calendar-model.ts";
import { fakeCalendarTeamId } from "./fake-calendar.ts";
import { approvalRequestOf, rejectedCreate } from "./flow-calendar.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import { expectReviews } from "./flow-reviews.ts";
import { callsOf } from "./flow-run.ts";
import type { FlowRun } from "./flow-run.ts";

const grantedEventTitle = "Yoga";

const alwaysForYoga = `Always for calendar ${fakeCalendarTeamId}, Thu 07:00-11:00, title ${grantedEventTitle}, guests ana@example.com`;

const createdWithTitle = Effect.fnUntraced(function* createdWithTitle(
  run: FlowRun,
  title: string
) {
  const creates = yield* callsOf(run, "create_event");
  return creates.filter(
    ({ arguments: args }) => (args as { summary?: string }).summary === title
  );
});

const scheduledTaskWaits = 3;

const coveredScheduledTask = Effect.fnUntraced(function* coveredScheduledTask(
  run: FlowRun
) {
  const { owner } = run;
  yield* owner.say(
    `${fakeScheduledTaskPrefix}${fakeCalendarCreatePrefix}${grantedEventTitle}`
  );
  yield* owner.nextMessage("Scheduled Task set");
  const taskMessage = yield* owner
    .nextMessage("Scheduled Task Turn with the covered create")
    .pipe(Effect.retry({ times: scheduledTaskWaits - 1 }));
  yield* expectText(
    "covered create of a Scheduled Task Turn",
    taskMessage,
    "Adds in 20 s: "
  );
  yield* flowCheck(
    "Undo button of the Scheduled Task Turn send",
    (taskMessage.buttons ?? []).some(({ text }) => text.includes("Undo")),
    `the buttons are ${JSON.stringify(taskMessage.buttons ?? [])}`
  );
  yield* expectText(
    "covered create of a Scheduled Task Turn sent",
    yield* owner.nextEdit("Outbox send of the Scheduled Task Turn create"),
    "Added: "
  );
  yield* flowCheck(
    "covered create of a Scheduled Task Turn sent once",
    (yield* createdWithTitle(run, grantedEventTitle)).length === 3,
    "the server did not get the Scheduled Task Turn create once"
  );
});

export const calendarGrantCoversTheNextEvent = Effect.fnUntraced(
  function* calendarGrantCoversTheNextEvent(run: FlowRun) {
    const { owner } = run;
    yield* owner.say(`${fakeZonePrefix}Europe/Warsaw`);
    yield* owner.nextMessage("time zone reply");

    const approval = yield* approvalRequestOf(
      run,
      `${fakeCalendarCreatePrefix}${grantedEventTitle}`,
      `create "${grantedEventTitle}" Thu 3 Dec 08:00-10:00`
    );
    const labels = (approval.buttons ?? []).map(({ text }) => text);
    yield* flowCheck(
      "Always button of a calendar card",
      labels.includes(alwaysForYoga),
      `the buttons are ${JSON.stringify(labels)}`
    );
    yield* owner.press(approval, "Always for");
    yield* owner.nextEdit("Always press of the calendar card");
    yield* owner.nextMessage("answer after the Always press");
    yield* flowCheck(
      "calendar create after Always",
      (yield* createdWithTitle(run, grantedEventTitle)).length === 1,
      "the server did not get exactly one create"
    );

    yield* owner.say(`${fakeCalendarCreatePrefix}${grantedEventTitle}`);
    const queued = yield* owner.nextMessage("covered calendar create");
    yield* expectText("covered calendar create", queued, "Adds in 20 s: ");
    yield* flowCheck(
      "covered calendar create waits",
      (yield* createdWithTitle(run, grantedEventTitle)).length === 1,
      "the server got the covered create before the Outbox delay"
    );
    const added = yield* owner.nextEdit("Outbox send of the covered create");
    yield* expectText("covered calendar create sent", added, "Added: ");
    yield* flowCheck(
      "Undo button after the Outbox send of an Undoable create",
      (added.buttons ?? []).some(({ text }) => text.includes("Undo")),
      `the buttons are ${JSON.stringify(added.buttons ?? [])}`
    );
    yield* flowCheck(
      "covered calendar create sent once",
      (yield* createdWithTitle(run, grantedEventTitle)).length === 2,
      "the server did not get the covered create once"
    );

    yield* rejectedCreate(run, "Gym", `create "Gym" Thu 3 Dec 08:00-10:00`);
    yield* coveredScheduledTask(run);
    yield* Console.log(
      "The Always press stored a Grant with the exact values of the call. The next call inside the bounds waited 20 s in the Outbox with no card, and Sent shows only after the calendar returned an event id. A call with another title got a card. A Scheduled Task Turn, a run without Owner words, made the same call: the Grant covered it, so it waited in the Outbox with no Proposal, and the alarm sent it."
    );
  }
);

const allowLine =
  "Allow without asking: Google Calendar create_event for calendar Personal, Tue 17:00-21:00, title Yoga, no guests";

const storedGrantCount = (run: FlowRun) =>
  run.observe.pipe(
    Effect.map(
      ({ journal }) =>
        journal.filter(({ _tag }) => _tag === "GrantStored").length
    )
  );

export const widerGrantFromOwnerWords = Effect.fnUntraced(
  function* widerGrantFromOwnerWords(run: FlowRun) {
    const { owner } = run;
    const grantsBefore = yield* storedGrantCount(run);
    yield* owner.say(fakeCalendarAllowMessage("Personal"));
    yield* owner.nextMessage("reply to the wider Grant request");
    const card = yield* owner.nextMessage("wider Grant card");
    yield* expectText("wider Grant card", card, allowLine);
    yield* flowCheck(
      "lookup of the calendar name",
      (yield* callsOf(run, "list_calendars")).length > 0,
      "the server got no list_calendars call"
    );
    yield* flowCheck(
      "no Grant before the tap",
      (yield* storedGrantCount(run)) === grantsBefore,
      "a Grant was stored before the tap"
    );
    yield* owner.press(card, "Allow");
    yield* owner.nextEdit("Allow press of the wider Grant card");
    yield* owner.nextMessage("answer after the Allow press");
    yield* flowCheck(
      "wider Grant stored",
      (yield* storedGrantCount(run)) === grantsBefore + 1,
      "the tap stored no Grant"
    );

    yield* owner.say(fakeCalendarAllowMessage("Family"));
    yield* expectText(
      "wider Grant with an ambiguous calendar",
      yield* owner.nextMessage("reply to the ambiguous request"),
      "more than one calendar named"
    );
    yield* flowCheck(
      "no second Grant",
      (yield* storedGrantCount(run)) === grantsBefore + 1,
      "a Grant was stored with no card"
    );
    yield* Console.log(
      "The Owner asked for a wider Grant in words. Code read the calendars to find Personal, showed a card with the bounds in plain words, and stored the Grant only on the tap. A name that two calendars have gave no card, and the model got the reason."
    );
  }
);

export const storedScriptRunsUnderTheGrant = Effect.fnUntraced(
  function* storedScriptRunsUnderTheGrant(run: FlowRun) {
    const { owner } = run;
    const createsBefore = (yield* createdWithTitle(run, grantedEventTitle))
      .length;
    yield* owner.say(`${fakeCalendarStoredScriptPrefix}${grantedEventTitle}`);
    yield* owner.nextMessage("reply to the Stored Script request");
    const card = yield* owner.nextMessage("Stored Script card");
    yield* expectText(
      "Stored Script card from the manifest",
      card,
      `Run a Stored Script every day at`
    );
    yield* expectText(
      "Stored Script card tools",
      card,
      `Google Calendar create_event (title ${grantedEventTitle}, guests ana@example.com)`
    );
    yield* owner.press(card, "Start");
    yield* owner.nextEdit("Start press of the Stored Script card");
    yield* expectText(
      "Stored Script start line",
      yield* owner.nextMessage("code line after Start"),
      `The Stored Script "Daily ${grantedEventTitle}" runs every day at`
    );
    const ran = yield* owner
      .nextMessage("Stored Script run")
      .pipe(Effect.retry({ times: scheduledTaskWaits - 1 }));
    yield* expectText(
      "Stored Script run message",
      ran,
      `"Daily ${grantedEventTitle}" ran.`
    );
    yield* expectText(
      "covered create of a Stored Script run",
      ran,
      "Adds in 20 s: "
    );
    yield* expectText(
      "covered create of a Stored Script run sent",
      yield* owner.nextEdit("Outbox send of the Stored Script create"),
      "Added: "
    );
    yield* flowCheck(
      "covered create of a Stored Script run sent once",
      (yield* createdWithTitle(run, grantedEventTitle)).length ===
        createsBefore + 1,
      "the server did not get the Stored Script create once"
    );
    yield* Console.log(
      "The Owner set up a Stored Script. Code ran it once on the real data, wrote the card from the manifest, and set a Schedule on the Start tap with one code line. At the due minute code ran the Script with no model call; the Grant covered its create, so it waited in the Outbox with Undo and the alarm sent it."
    );
  }
);

const actedEventTitle = "Pilates";

export const watchFireRunsAStoredScript = Effect.fnUntraced(
  function* watchFireRunsAStoredScript(run: FlowRun) {
    const { owner } = run;
    const label = `${actedEventTitle} notes`;
    const createsBefore = (yield* createdWithTitle(run, actedEventTitle))
      .length;
    yield* owner.say(`${fakeCalendarWatchPrefix}${actedEventTitle}`);
    yield* owner.nextMessage("reply to the watch request");
    const card = yield* owner.nextMessage("watch card with a Stored Script");
    yield* expectText(
      "watch card from the manifest",
      card,
      `Watch "${label}": when a note about ${actedEventTitle} arrives, change Google Calendar create_event (title ${actedEventTitle})?`
    );
    yield* owner.press(card, "Start");
    yield* owner.nextEdit("Start press of the watch card");
    yield* owner.nextMessage("answer after the Start press");
    yield* owner.say(`${fakeKeepPrefix}${actedEventTitle} class on Thursday`);
    yield* owner.nextMessage("reply to the kept note");
    const ran = yield* owner.nextMessage("Stored Script run of the fire");
    yield* expectText("fire run message", ran, `"${label}" ran.`);
    yield* expectText(
      "uncovered change of an untrusted fire waits",
      ran,
      "Some changes wait for your tap."
    );
    yield* flowCheck(
      "no Trigger Turn message",
      !ran.text.includes("Heads up"),
      `the fire message is ${ran.text}`
    );
    yield* expectText(
      "card of the waiting change",
      yield* owner.nextMessage("card of the fire run change"),
      `"${actedEventTitle}"`
    );
    yield* flowCheck(
      "no create before the tap",
      (yield* createdWithTitle(run, actedEventTitle)).length === createsBefore,
      "the server got a create with no tap"
    );
    yield* Console.log(
      "The Owner set up a watch that acts. Code wrote one card with the manifest lines. A new note fired the watch, and code ran its Stored Script in place of a Trigger Turn, with no model call. The note came from outside, and no Grant covers the title, so the create waits on a card that code sent."
    );
  }
);

export const calendarGrants = Effect.fnUntraced(function* calendarGrants(
  run: FlowRun
) {
  yield* Console.log("\n== 15f. A calendar Grant with bounds");
  yield* calendarGrantCoversTheNextEvent(run).pipe(
    expectReviews(run, "the calendar Grant", [])
  );
  yield* Console.log("\n== 15g. A wider Grant from the Owner's words");
  yield* widerGrantFromOwnerWords(run).pipe(
    expectReviews(run, "the wider Grant", [])
  );
  yield* Console.log("\n== 15h. A Stored Script run under the Grant");
  yield* storedScriptRunsUnderTheGrant(run).pipe(
    expectReviews(run, "the Stored Script", [])
  );
  yield* Console.log("\n== 15i. A watch fire runs a Stored Script");
  yield* watchFireRunsAStoredScript(run).pipe(
    expectReviews(run, "the watch Stored Script", [])
  );
});
