import { Data, Effect, Schema } from "effect";

import { BookingRecordSchema } from "./booking-record.ts";
import type { BookingRecord, SiteSwitch } from "./booking-record.ts";
import type { BookingSite } from "./booking-site.ts";

export const recordRoute = "/record";
export const resetRoute = "/reset";
export const switchRoute = "/switch";

class BookingDeskFailed extends Data.TaggedError("BookingDeskFailed")<{
  readonly cause: unknown;
}> {}

export interface BookingDesk {
  readonly reset: Effect.Effect<void>;
  readonly turnOn: (name: SiteSwitch) => Effect.Effect<void>;
  readonly record: Effect.Effect<BookingRecord>;
}

export const deskOf = (site: BookingSite): BookingDesk => ({
  reset: Effect.sync(() => site.reset()),
  turnOn: (name) => Effect.sync(() => site.turnOn(name)),
  record: Effect.sync(() => site.record),
});

export const deskAt = (deskUrl: string): BookingDesk => {
  const ask = (route: string, init?: RequestInit) =>
    Effect.tryPromise({
      try: async () => {
        const response = await fetch(new URL(route, deskUrl), init);
        if (!response.ok) {
          throw new Error(`${route} answered ${response.status}`);
        }
        return await response.json();
      },
      catch: (cause) => new BookingDeskFailed({ cause }),
    }).pipe(Effect.orDie);
  const post = (route: string, body: unknown) =>
    Effect.asVoid(ask(route, { method: "POST", body: JSON.stringify(body) }));
  return {
    reset: post(resetRoute, {}),
    turnOn: (name) => post(switchRoute, { turnOn: name }),
    record: ask(recordRoute).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(BookingRecordSchema)),
      Effect.orDie
    ),
  };
};
