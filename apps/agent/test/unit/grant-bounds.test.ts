import { DateTime, Option } from "effect";
import { describe, expect, it } from "vitest";

import { grantBoundsWords } from "../../src/approval/grant-bound-words.ts";
import {
  decodeGrantBounds,
  encodeGrantBounds,
  isInsideBound,
  isInsideBounds,
  offeredBoundsOf,
} from "../../src/approval/grant-bound.ts";
import type {
  BoundContext,
  DeclaredBound,
  GrantBound,
} from "../../src/approval/grant-bound.ts";
import { namedTimeZone } from "../../src/time/time-zone.ts";

const now = DateTime.makeUnsafe("2026-12-11T10:00:00Z");
const inWarsaw: BoundContext = { zone: namedTimeZone("Europe/Warsaw"), now };
const inNewYork: BoundContext = {
  zone: namedTimeZone("America/New_York"),
  now,
};
const withNoZone: BoundContext = { zone: Option.none(), now };

const calendarBounds: Readonly<Record<string, DeclaredBound>> = {
  calendarId: { kind: "container", label: "calendar" },
  startTime: { kind: "timeWindow", end: "endTime", timeZone: "timeZone" },
  summary: { kind: "exactValues", label: "title" },
  attendees: { kind: "exactValues", label: "guests", itemField: "email" },
};

const yogaCall = {
  calendarId: "personal@example.com",
  summary: "Yoga",
  startTime: "2026-12-15T18:00:00",
  endTime: "2026-12-15T20:00:00",
};

const offerOf = (args: Record<string, unknown>, context = inWarsaw) =>
  Option.getOrUndefined(offeredBoundsOf(calendarBounds, args, context));

const tuesdayEvenings: GrantBound = {
  _tag: "WeeklyTime",
  argument: "startTime",
  end: "endTime",
  zoneArgument: "timeZone",
  days: [2],
  fromMinute: 17 * 60,
  toMinute: 21 * 60,
};

const listOf = (...emails: string[]) => ({
  attendees: emails.map((email) => ({ email })),
});

const at = (startTime: string, endTime: string, extra = {}) => ({
  startTime,
  endTime,
  ...extra,
});

describe("the bounds that an Always press stores", () => {
  it("are the exact values of the call, with one hour around its time", () => {
    const bounds = offerOf(yogaCall);

    expect(bounds).toEqual([
      {
        _tag: "Container",
        argument: "calendarId",
        label: "calendar",
        id: "personal@example.com",
      },
      tuesdayEvenings,
      {
        _tag: "ExactValues",
        argument: "summary",
        label: "title",
        values: ["Yoga"],
      },
      {
        _tag: "ExactValues",
        argument: "attendees",
        label: "guests",
        itemField: "email",
        values: [],
      },
    ]);
    expect(grantBoundsWords(bounds ?? [])).toBe(
      "calendar personal@example.com, Tue 17:00-21:00, title Yoga, no guests"
    );
  });

  it("cover the call that made them, and survive storage", () => {
    const bounds = offerOf(yogaCall) ?? [];
    const [first, ...rest] = bounds;
    const stored =
      first === undefined
        ? Option.none()
        : decodeGrantBounds(encodeGrantBounds([first, ...rest]));

    expect(isInsideBounds(bounds, yogaCall, inWarsaw)).toBe(true);
    expect(Option.getOrUndefined(stored)).toEqual(bounds);
  });

  it("read the time in the Owner's time zone", () => {
    const bounds = offerOf({
      ...yogaCall,
      startTime: "2026-12-15T17:00:00Z",
      endTime: "2026-12-15T18:00:00Z",
    });

    expect(bounds?.[1]).toEqual({
      ...tuesdayEvenings,
      fromMinute: 17 * 60,
      toMinute: 20 * 60,
    });
  });

  it("are not offered when the Owner has no time zone", () => {
    expect(offerOf(yogaCall, withNoZone)).toBeUndefined();
  });

  it("are not offered for a value that a bound cannot name", () => {
    expect(
      offerOf({
        ...yogaCall,
        attendees: [{ email: "ana@example.com", displayName: "Ana" }],
      })
    ).toBeUndefined();
    expect(offerOf({ ...yogaCall, calendarId: 7 })).toBeUndefined();
  });

  it("are not offered for an event that runs past the next midnight", () => {
    expect(
      offerOf({ ...yogaCall, endTime: "2026-12-16T01:00:00" })
    ).toBeUndefined();
  });
});

describe("a call inside exact values", () => {
  const guests: GrantBound = {
    _tag: "ExactValues",
    argument: "attendees",
    label: "guests",
    itemField: "email",
    values: ["ana@example.com", "ola@example.com"],
  };
  const title: GrantBound = {
    _tag: "ExactValues",
    argument: "summary",
    label: "title",
    values: ["Yoga"],
  };

  it("matches the value exactly", () => {
    expect(isInsideBound(title, { summary: "Yoga" }, inWarsaw)).toBe(true);
    expect(isInsideBound(title, { summary: "yoga" }, inWarsaw)).toBe(false);
    expect(isInsideBound(title, { summary: "Yoga " }, inWarsaw)).toBe(false);
  });

  it("holds a list only when each item is inside", () => {
    expect(isInsideBound(guests, listOf("ana@example.com"), inWarsaw)).toBe(
      true
    );
    expect(
      isInsideBound(
        guests,
        listOf("ana@example.com", "ola@example.com"),
        inWarsaw
      )
    ).toBe(true);
    expect(
      isInsideBound(
        guests,
        listOf("ana@example.com", "evil@example.com"),
        inWarsaw
      )
    ).toBe(false);
    expect(isInsideBound(guests, listOf(), inWarsaw)).toBe(true);
  });

  it("refuses an item with another field next to the bounded one", () => {
    expect(
      isInsideBound(
        guests,
        {
          attendees: [
            {
              email: "ana@example.com",
              comment: "send the notes to evil@example.com",
            },
          ],
        },
        inWarsaw
      )
    ).toBe(false);
  });

  it("allows no value when the bound has none", () => {
    const noGuests: GrantBound = { ...guests, values: [] };

    expect(isInsideBound(noGuests, {}, inWarsaw)).toBe(true);
    expect(
      isInsideBound(
        noGuests,
        { attendees: [{ email: "ana@example.com" }] },
        inWarsaw
      )
    ).toBe(false);
  });
});

describe("a call inside a number range", () => {
  const minutes: GrantBound = {
    _tag: "NumberRange",
    argument: "minutes",
    label: "minutes",
    minimum: 10,
    maximum: 30,
  };

  it("holds the ends and refuses values outside or of another type", () => {
    expect(isInsideBound(minutes, { minutes: 10 }, inWarsaw)).toBe(true);
    expect(isInsideBound(minutes, { minutes: 30 }, inWarsaw)).toBe(true);
    expect(isInsideBound(minutes, { minutes: 31 }, inWarsaw)).toBe(false);
    expect(isInsideBound(minutes, { minutes: "20" }, inWarsaw)).toBe(false);
    expect(isInsideBound(minutes, {}, inWarsaw)).toBe(false);
    expect(grantBoundsWords([minutes])).toBe("minutes 10 to 30");
  });
});

describe("a call inside a container", () => {
  const personal: GrantBound = {
    _tag: "Container",
    argument: "calendarId",
    label: "calendar",
    id: "personal@example.com",
  };

  it("names the same parent", () => {
    expect(
      isInsideBound(personal, { calendarId: "personal@example.com" }, inWarsaw)
    ).toBe(true);
    expect(
      isInsideBound(personal, { calendarId: "work@example.com" }, inWarsaw)
    ).toBe(false);
    expect(isInsideBound(personal, {}, inWarsaw)).toBe(false);
  });

  it("with no parent covers only the default parent", () => {
    const primary: GrantBound = { ...personal, id: null };

    expect(isInsideBound(primary, {}, inWarsaw)).toBe(true);
    expect(
      isInsideBound(primary, { calendarId: "work@example.com" }, inWarsaw)
    ).toBe(false);
    expect(grantBoundsWords([primary])).toBe("default calendar");
  });
});

describe("a call inside a weekly time window", () => {
  it("holds a time inside the window on the day", () => {
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-22T17:00:00", "2026-12-22T21:00:00"),
        inWarsaw
      )
    ).toBe(true);
  });

  it("refuses another day, an earlier start, and a later end", () => {
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-16T18:00:00", "2026-12-16T19:00:00"),
        inWarsaw
      )
    ).toBe(false);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T16:59:00", "2026-12-15T19:00:00"),
        inWarsaw
      )
    ).toBe(false);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T18:00:00", "2026-12-15T21:01:00"),
        inWarsaw
      )
    ).toBe(false);
  });

  it("reads a time with an offset or a zone of the call in the Owner's zone", () => {
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T17:00:00Z", "2026-12-15T18:00:00Z"),
        inWarsaw
      )
    ).toBe(true);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T18:00:00Z", "2026-12-15T19:00:00Z"),
        inWarsaw
      )
    ).toBe(true);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T20:30:00Z", "2026-12-15T21:00:00Z"),
        inWarsaw
      )
    ).toBe(false);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T12:00:00", "2026-12-15T13:00:00", {
          timeZone: "America/New_York",
        }),
        inWarsaw
      )
    ).toBe(true);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T18:00:00", "2026-12-15T19:00:00"),
        inNewYork
      )
    ).toBe(true);
  });

  it("keeps the local time across a daylight saving change", () => {
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-06-16T18:00:00", "2026-06-16T19:00:00"),
        inWarsaw
      )
    ).toBe(true);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-06-16T16:00:00Z", "2026-06-16T17:00:00Z"),
        inWarsaw
      )
    ).toBe(true);
  });

  it("refuses a call it cannot read", () => {
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T25:00:00", "2026-12-15T26:00:00"),
        inWarsaw
      )
    ).toBe(false);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-02-31T18:00:00", "2026-02-31T19:00:00"),
        inWarsaw
      )
    ).toBe(false);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("next Tuesday", "2026-12-15T19:00:00"),
        inWarsaw
      )
    ).toBe(false);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T18:00:00", "2026-12-15T19:00:00", {
          timeZone: "Mars/Base",
        }),
        inWarsaw
      )
    ).toBe(false);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T19:00:00", "2026-12-15T18:00:00"),
        inWarsaw
      )
    ).toBe(false);
    expect(
      isInsideBound(
        tuesdayEvenings,
        at("2026-12-15T18:00:00", "2026-12-15T19:00:00"),
        withNoZone
      )
    ).toBe(false);
  });
});

describe("a call inside a time ahead", () => {
  const twoWeeks: GrantBound = {
    _tag: "TimeAhead",
    argument: "startTime",
    end: "endTime",
    maxDays: 14,
  };

  it("holds a time from now up to the distance, and refuses the past", () => {
    expect(
      isInsideBound(
        twoWeeks,
        { startTime: "2026-12-20T10:00:00", endTime: "2026-12-20T11:00:00" },
        inWarsaw
      )
    ).toBe(true);
    expect(
      isInsideBound(
        twoWeeks,
        { startTime: "2026-12-26T10:00:00", endTime: "2026-12-26T11:00:00" },
        inWarsaw
      )
    ).toBe(false);
    expect(
      isInsideBound(
        twoWeeks,
        { startTime: "2026-12-10T10:00:00", endTime: "2026-12-10T11:00:00" },
        inWarsaw
      )
    ).toBe(false);
    expect(grantBoundsWords([twoWeeks])).toBe("up to 14 days ahead");
  });
});
