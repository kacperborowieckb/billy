import { Console, Effect } from "effect";

import { fakeZonePrefix } from "../fake-time-zone.ts";
import { fakeCalendarCreatePrefix } from "./fake-calendar-model.ts";
import { fakeCalendarTeamId } from "./fake-calendar.ts";
import { approvalRequestOf, rejectedCreate } from "./flow-calendar.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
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
    yield* expectText("covered calendar create", queued, "Sends in 20 s: ");
    yield* flowCheck(
      "covered calendar create waits",
      (yield* createdWithTitle(run, grantedEventTitle)).length === 1,
      "the server got the covered create before the Outbox delay"
    );
    yield* expectText(
      "covered calendar create sent",
      yield* owner.nextEdit("Outbox send of the covered create"),
      "Sent: "
    );
    yield* flowCheck(
      "covered calendar create sent once",
      (yield* createdWithTitle(run, grantedEventTitle)).length === 2,
      "the server did not get the covered create once"
    );

    yield* rejectedCreate(run, "Gym", `create "Gym" Thu 3 Dec 08:00-10:00`);
    yield* Console.log(
      "The Always press stored a Grant with the exact values of the call. The next call inside the bounds waited 20 s in the Outbox with no card, and Sent shows only after the calendar returned an event id. A call with another title got a card."
    );
  }
);
