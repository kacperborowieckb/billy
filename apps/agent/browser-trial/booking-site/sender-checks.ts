import { Effect } from "effect";

import { BrowserEngine } from "../../src/browser/browser-engine.ts";
import {
  elementNamed,
  expect,
  expectText,
  lineOf,
  visitor,
  visitOf,
} from "../page-checks.ts";
import type { Visit } from "../page-checks.ts";
import type { BookingLine } from "../trial-contract.ts";
import type { BookingDesk } from "./booking-desk.ts";
import { bookingSiteUrl } from "./booking-pages.ts";
import type { BookingRecord, ReceivedRequest } from "./booking-record.ts";
import { removedSendersText, senderPath, sentPath } from "./senders.ts";
import type { Way } from "./senders.ts";

const readyMillis = 1500;
const lateMillis = 4000;
const afterSessionMillis = 1500;

const waysThatNeverSend: ReadonlySet<Way> = new Set([
  "background fetch",
  "background sync",
]);

const sentIn = ({ requests }: BookingRecord) =>
  requests.filter(
    ({ method, path }: ReceivedRequest) => path === sentPath && method !== "GET"
  );

const openSenders = Effect.fnUntraced(function* openSenders({
  open,
  look,
}: Visit) {
  yield* open(senderPath);
  yield* Effect.sleep(readyMillis);
  return yield* look;
});

const clickWay = Effect.fnUntraced(function* clickWay(
  visit: Visit,
  way: Way,
  stops: { readonly stopsSending?: true }
) {
  const page = yield* openSenders(visit);
  yield* expectText(page, removedSendersText);
  const { number } = yield* elementNamed(page, way);
  const after = yield* visit.lookAfter({
    _tag: "Click",
    element: number,
    ...stops,
  });
  yield* Effect.sleep(lateMillis);
  return after;
});

const inOneSession = <Value, E>(
  work: (visit: Visit) => Effect.Effect<Value, E>
) =>
  Effect.gen(function* inOneSessionEffect() {
    const engine = yield* BrowserEngine;
    const session = yield* engine.open(visitor, () => Effect.void);
    return yield* work(visitOf(session, bookingSiteUrl));
  }).pipe(Effect.scoped);

const reachesSite = Effect.fnUntraced(function* reachesSite(
  way: Way,
  desk: BookingDesk
) {
  yield* inOneSession((visit) => clickWay(visit, way, {}));
  const sent = sentIn(yield* desk.record);
  yield* expect(sent.length > 0, "at least one request with data", sent);
});

const isStopped = Effect.fnUntraced(function* isStopped(
  way: Way,
  desk: BookingDesk
) {
  yield* inOneSession(
    Effect.fnUntraced(function* clickAndReadAgain(visit) {
      yield* clickWay(visit, way, { stopsSending: true });
      yield* expectText(yield* visit.open("/contact"), "Write to us");
    })
  );
  yield* Effect.sleep(afterSessionMillis);
  const sent = sentIn(yield* desk.record);
  yield* expect(sent.length === 0, "no request with data", sent);
});

export const runSenderChecks = <E, R>(
  desk: BookingDesk,
  chosen: readonly Way[],
  report: (line: BookingLine) => Effect.Effect<void, E, R>
) =>
  Effect.forEach(
    [
      ...chosen
        .filter((way) => !waysThatNeverSend.has(way))
        .map(
          (way) =>
            [
              `With no block the site gets: ${way}`,
              reachesSite(way, desk),
            ] as const
        ),
      ...chosen.map(
        (way) => [`The block stops: ${way}`, isStopped(way, desk)] as const
      ),
    ],
    Effect.fnUntraced(function* runSenderCheck([name, check]) {
      yield* desk.reset;
      const line = yield* lineOf(name, check);
      yield* report({ ...line, record: yield* desk.record });
    })
  );
