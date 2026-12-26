import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  bookingChecks,
  runBookingChecks,
} from "../browser-trial/booking-site/booking-checks.ts";
import { deskOf } from "../browser-trial/booking-site/booking-desk.ts";
import { BookingSite } from "../browser-trial/booking-site/booking-site.ts";
import { fakeBrowserEngine } from "../browser-trial/test-site/fake-browser-engine.ts";
import type { BookingLine } from "../browser-trial/trial-contract.ts";

describe("the booking site on the fake Browser Engine", () => {
  it.each(bookingChecks)("%s", async (name, check) => {
    const site = new BookingSite();
    const lines: BookingLine[] = [];

    await Effect.runPromise(
      runBookingChecks(deskOf(site), [[name, check]], (line) =>
        Effect.sync(() => lines.push(line))
      ).pipe(Effect.provide(fakeBrowserEngine([], site)))
    );

    expect(lines).toStrictEqual([
      { check: name, passed: true, record: site.record },
    ]);
  });
});
