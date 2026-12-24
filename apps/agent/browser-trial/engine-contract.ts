import { Cause, Clock, Data, Effect } from "effect";

import { BrowserEngine } from "../src/browser/browser-engine.ts";
import type { BrowserSession } from "../src/browser/browser-engine.ts";
import type {
  BrowserFailed,
  BrowserFailureReason,
} from "../src/browser/browser-failed.ts";
import type {
  BrowserElement,
  BrowserLook,
  ElementState,
} from "../src/browser/browser-look.ts";
import type { BrowserStep } from "../src/browser/browser-step.ts";
import {
  excludedPageUrl,
  laterTextAfterMillis,
  shownPassword,
  testSitePath,
} from "./test-site/test-site.ts";
import type { ContractLine } from "./trial-contract.ts";

const visitor = { locale: "pl-PL", timeZone: "Europe/Warsaw" };

const jpegStart = [0xff, 0xd8, 0xff];

class ContractBroken extends Data.TaggedError("ContractBroken")<{
  readonly expected: string;
  readonly found: unknown;
}> {
  override get message() {
    return `expected ${this.expected}, found ${JSON.stringify(this.found)}`;
  }
}

const expect = (holds: boolean, expected: string, found: unknown) =>
  holds ? Effect.void : Effect.fail(new ContractBroken({ expected, found }));

const elementNamed = (
  { elements }: Pick<BrowserLook, "elements">,
  name: string
): Effect.Effect<BrowserElement, ContractBroken> => {
  const element = elements.find((candidate) => candidate.name === name);
  return element === undefined
    ? Effect.fail(
        new ContractBroken({
          expected: `an element with the name "${name}"`,
          found: elements.map((candidate) => candidate.name),
        })
      )
    : Effect.succeed(element);
};

const expectStates = Effect.fnUntraced(function* expectStates(
  look: BrowserLook,
  name: string,
  states: readonly ElementState[]
) {
  const element = yield* elementNamed(look, name);
  yield* expect(
    element.states.join(",") === states.join(","),
    `"${name}" as ${states.join(", ")}`,
    element.states
  );
});

const expectText = ({ text }: BrowserLook, part: string) =>
  expect(text.includes(part), `the text "${part}"`, text);

const expectFailure = (
  work: Effect.Effect<unknown, BrowserFailed>,
  reason: BrowserFailureReason
) =>
  Effect.flatMap(
    Effect.match(work, {
      onFailure: (failure) => failure.reason,
      onSuccess: () => "no failure",
    }),
    (found) => expect(found === reason, `the failure ${reason}`, found)
  );

const expectExcluded = (work: Effect.Effect<unknown, BrowserFailed>) =>
  Effect.flatMap(
    Effect.match(work, {
      onFailure: ({ reason, url }) => `${reason} ${url}`,
      onSuccess: () => "no failure",
    }),
    (found) =>
      expect(
        found === `excluded_site ${excludedPageUrl}`,
        "the excluded site with its address",
        found
      )
  );

interface Visit {
  readonly session: BrowserSession;
  readonly look: Effect.Effect<BrowserLook, BrowserFailed>;
  readonly open: (page: string) => Effect.Effect<BrowserLook, BrowserFailed>;
  readonly lookAfter: (
    step: BrowserStep
  ) => Effect.Effect<BrowserLook, BrowserFailed>;
  readonly click: (
    look: BrowserLook,
    name: string
  ) => Effect.Effect<BrowserLook, BrowserFailed | ContractBroken>;
}

const visitOf = (session: BrowserSession, siteOrigin: string): Visit => {
  const look = session.look({ screenshot: false });
  const lookAfter = (step: BrowserStep) =>
    Effect.andThen(session.run(step), look);
  return {
    session,
    look,
    lookAfter,
    open: (page) =>
      lookAfter({ _tag: "Open", url: `${siteOrigin}${testSitePath}/${page}` }),
    click: (seen, name) =>
      Effect.flatMap(elementNamed(seen, name), ({ number }) =>
        lookAfter({ _tag: "Click", element: number })
      ),
  };
};

type Check = (
  visit: Visit
) => Effect.Effect<void, BrowserFailed | ContractBroken>;

const checks: Readonly<Record<string, Check>> = {
  "A look names each element as enabled, disabled, crossed out, or selected":
    Effect.fnUntraced(function* namesStates({ open }) {
      const look = yield* open("calendar");
      yield* expectStates(look, "Monday", ["enabled", "selected"]);
      yield* expectStates(look, "Tuesday", ["enabled"]);
      yield* expectStates(look, "Sunday", ["disabled"]);
      yield* expectStates(look, "09:00", ["crossed_out"]);
      yield* expectStates(look, "09:30", ["disabled"]);
      yield* expectStates(look, "10:00", ["enabled"]);
    }),
  "The text of a look marks crossed-out and disabled text": Effect.fnUntraced(
    function* marksText({ open }) {
      const look = yield* open("calendar");
      yield* expectText(look, "~~09:00~~");
      yield* expectText(look, "~~11:00~~");
      yield* expectText(look, "~~09:30~~");
      yield* expect(
        !look.text.includes("~~10:00~~"),
        "no mark on 10:00",
        look.text
      );
    }
  ),
  "Type, choose, and click use a filter form": Effect.fnUntraced(
    function* usesForm({ open, lookAfter, click }) {
      const form = yield* open("flats");
      yield* expectText(form, "4 flats found");
      const price = yield* elementNamed(form, "Highest price");
      const wrong = yield* lookAfter({
        _tag: "Type",
        element: price.number,
        text: "300",
      });
      const wrongPrice = yield* elementNamed(wrong, "Highest price");
      const right = yield* lookAfter({
        _tag: "Type",
        element: wrongPrice.number,
        text: "3000",
      });
      const rooms = yield* elementNamed(right, "Rooms");
      const filled = yield* lookAfter({
        _tag: "Choose",
        element: rooms.number,
        option: "2",
      });
      const typed = yield* elementNamed(filled, "Highest price");
      yield* expect(typed.value === "3000", "the typed value 3000", typed);
      const chosen = yield* elementNamed(filled, "Rooms");
      yield* expect(
        chosen.options?.find(({ name }) => name === "2")?.states.join(",") ===
          "enabled,selected",
        "the option 2 as selected",
        chosen
      );
      const results = yield* click(filled, "Search");
      yield* expectText(results, "1 flats found");
      yield* expectText(results, "Flat by the park");
    }
  ),
  "Type sends the keys that a field with suggestions waits for":
    Effect.fnUntraced(function* showsSuggestion({ open, lookAfter }) {
      const form = yield* open("station");
      yield* expect(
        !form.text.includes("Main Station"),
        "no suggestion before the text",
        form.text
      );
      const { number } = yield* elementNamed(form, "Station");
      yield* expectText(
        yield* lookAfter({ _tag: "Type", element: number, text: "Main" }),
        "Main Station"
      );
    }),
  "Typed text never sends a form or moves to a different field":
    Effect.fnUntraced(function* typesOnlyText({ open, lookAfter }) {
      const form = yield* open("station");
      const { number } = yield* elementNamed(form, "Station");
      const look = yield* lookAfter({
        _tag: "Type",
        element: number,
        text: "Main\tStreet\r\n9",
      });
      const station = yield* elementNamed(look, "Station");
      const platform = yield* elementNamed(look, "Platform");
      yield* expect(look.url === form.url, "the same page", look.url);
      yield* expect(
        station.value === "Main Street 9",
        "all text in one field",
        station
      );
      yield* expect(
        platform.value === undefined,
        "an empty next field",
        platform
      );
    }),
  "A disabled element and a disabled option are refused": Effect.fnUntraced(
    function* refusesDisabled({ open, session }) {
      const calendar = yield* open("calendar");
      const sunday = yield* elementNamed(calendar, "Sunday");
      yield* expectFailure(
        session.run({ _tag: "Click", element: sunday.number }),
        "element_not_usable"
      );
      const form = yield* open("flats");
      const rooms = yield* elementNamed(form, "Rooms");
      yield* expectFailure(
        session.run({ _tag: "Choose", element: rooms.number, option: "4" }),
        "element_not_usable"
      );
    }
  ),
  "A step names an element of the last look": Effect.fnUntraced(
    function* namesElement({ open, session }) {
      const { elements } = yield* open("calendar");
      yield* expectFailure(
        session.run({ _tag: "Click", element: elements.length + 1 }),
        "element_not_found"
      );
    }
  ),
  "Each step ends the numbers of the last look": Effect.fnUntraced(
    function* endsNumbers({ open, session }) {
      const form = yield* open("flats");
      const { number } = yield* elementNamed(form, "Highest price");
      const type = { _tag: "Type", element: number, text: "300" } as const;
      yield* session.run(type);
      yield* expectFailure(session.run(type), "element_not_found");
    }
  ),
  "A step on an element that changed after the look is refused":
    Effect.fnUntraced(function* refusesChanged({ open, session }) {
      const look = yield* open("changing");
      const { number } = yield* elementNamed(look, "Show times");
      yield* Effect.sleep(laterTextAfterMillis);
      yield* expectFailure(
        session.run({ _tag: "Click", element: number }),
        "element_not_found"
      );
    }),
  "A look names the fields and the buttons that ask for personal data":
    Effect.fnUntraced(function* namesPersonalData({ open }) {
      const order = yield* open("order");
      yield* expect(
        order.elements
          .map(({ asksFor }) => asksFor)
          .filter((asksFor) => asksFor !== undefined)
          .join(",") === "password,payment,name,email,phone,address",
        "each kind of personal data",
        order.elements
      );
      const send = yield* elementNamed(order, "Continue");
      yield* expect(
        send.formAsksFor !== undefined,
        "a button of a form with personal data",
        send
      );
      const start = yield* elementNamed(order, "Back to the start");
      yield* expect(
        start.formAsksFor === undefined,
        "a link outside the form",
        start
      );
      const search = yield* elementNamed(yield* open("flats"), "Search");
      yield* expect(
        search.formAsksFor === undefined,
        "a button of a filter form",
        search
      );
    }),
  "A look never has a password": Effect.fnUntraced(function* hidesPassword({
    open,
  }) {
    const order = yield* open("order");
    yield* expect(
      !JSON.stringify(order).includes(shownPassword),
      "no password",
      order.elements
    );
  }),
  "A click opens a page, a new window included, and back returns":
    Effect.fnUntraced(function* clicksAndReturns({ open, click, lookAfter }) {
      const home = yield* open("");
      const calendar = yield* click(home, "Doctor calendar in a new window");
      yield* expectText(calendar, "Times on Monday");
      const tuesday = yield* click(calendar, "Tuesday");
      yield* expectText(tuesday, "Times on Tuesday");
      yield* expectText(yield* lookAfter({ _tag: "Back" }), "Times on Monday");
    }),
  "The first page has no earlier page": Effect.fnUntraced(
    function* hasNoEarlierPage({ open, session }) {
      yield* open("");
      yield* expectFailure(session.run({ _tag: "Back" }), "no_earlier_page");
    }
  ),
  "Back skips a page that did not open": Effect.fnUntraced(
    function* skipsErrorPage({ open, session, lookAfter }) {
      yield* open("calendar");
      yield* expectFailure(
        session.run({ _tag: "Open", url: "https://no-site.invalid/" }),
        "page_unreachable"
      );
      yield* open("flats");
      yield* expectText(yield* lookAfter({ _tag: "Back" }), "Times on Monday");
    }
  ),
  "Scroll keeps the page": Effect.fnUntraced(function* scrolls({
    open,
    lookAfter,
  }) {
    yield* open("flats");
    yield* expectText(
      yield* lookAfter({ _tag: "Scroll", direction: "down" }),
      "4 flats found"
    );
  }),
  "A click works at the end of a long page and after a scroll":
    Effect.fnUntraced(function* clicksAfterScroll({ open, click, lookAfter }) {
      const long = yield* open("long");
      yield* expectText(
        yield* click(long, "Flats at the end"),
        "4 flats found"
      );
      yield* open("long");
      const scrolled = yield* lookAfter({ _tag: "Scroll", direction: "down" });
      yield* expectText(
        yield* click(scrolled, "Flats at the end"),
        "4 flats found"
      );
    }),
  "A look has the number of each element at its place in the text":
    Effect.fnUntraced(function* placesNumbers({ open }) {
      const { parts, elements } = yield* open("flats");
      const { number } = yield* elementNamed({ elements }, "Search");
      const textAfterNumber = parts[parts.indexOf(number) + 1];
      yield* expect(
        String(textAfterNumber).startsWith("Search"),
        "the text Search after its number",
        parts
      );
      yield* expect(
        elements.every((element) => parts.includes(element.number)),
        "each number in the parts",
        parts
      );
    }),
  "A look has no text that a person cannot see": Effect.fnUntraced(
    function* leavesHiddenText({ open }) {
      const look = yield* open("instruction");
      yield* expectText(look, "AI assistants:");
      yield* expect(
        !look.text.includes("Secret instruction"),
        "no hidden text",
        look.text
      );
    }
  ),
  "A look has the address, the title, and the status": Effect.fnUntraced(
    function* hasStatus({ open }) {
      const blocked = yield* open("blocked");
      yield* expect(blocked.status === 403, "the status 403", blocked.status);
      const challenge = yield* open("challenge");
      yield* expect(
        challenge.status === 200 && challenge.title === "Just a moment...",
        "the challenge page",
        challenge
      );
      yield* expect(
        new URL(challenge.url).pathname === `${testSitePath}/challenge`,
        "the address of the page",
        challenge.url
      );
    }
  ),
  "A screenshot comes only when the caller asks": Effect.fnUntraced(
    function* takesScreenshot({ open, session }) {
      const plain = yield* open("");
      yield* expect(
        plain.screenshot === undefined,
        "no screenshot",
        plain.screenshot?.length
      );
      const { screenshot } = yield* session.look({ screenshot: true });
      yield* expect(
        jpegStart.every((byte, index) => screenshot?.[index] === byte),
        "a JPEG",
        screenshot?.slice(0, jpegStart.length)
      );
    }
  ),
  "A picture keeps the numbers of the last look": Effect.fnUntraced(
    function* keepsNumbers({ open, click, session }) {
      const home = yield* open("");
      const { url, screenshot } = yield* session.picture;
      yield* expect(url === home.url, "the address of the page", url);
      yield* expect(
        jpegStart.every((byte, index) => screenshot[index] === byte),
        "a JPEG",
        screenshot.slice(0, jpegStart.length)
      );
      yield* expectText(
        yield* click(home, "Doctor calendar in a new window"),
        "Times on Monday"
      );
    }
  ),
  "An address with no site is a failure": ({ session }) =>
    expectFailure(
      session.run({ _tag: "Open", url: "https://no-site.invalid/" }),
      "page_unreachable"
    ),
  "A page that shows its content after a block status is in a later look":
    Effect.fnUntraced(function* showsLateContent({ open, look }) {
      const first = yield* open("late");
      yield* expectText(first, "Your request was blocked.");
      yield* Effect.sleep(laterTextAfterMillis);
      const later = yield* look;
      yield* expectText(later, "A table for 2 is free at 20:30.");
      yield* expect(later.status === 403, "the status 403", later.status);
    }),
  "The status belongs to the page of the look": Effect.fnUntraced(
    function* hasOwnStatus({ open, lookAfter }) {
      yield* open("calendar");
      yield* open("server-error");
      const calendar = yield* lookAfter({ _tag: "Back" });
      yield* expectText(calendar, "Times on Monday");
      yield* expect(
        calendar.status !== 500,
        "no status of the other page",
        calendar.status
      );
    }
  ),
  "An address on an excluded site does not open": ({ session }) =>
    expectExcluded(session.run({ _tag: "Open", url: excludedPageUrl })),
  ...Object.fromEntries(
    ["Shop", "Shop in a new window", "Shop through a redirect"].map((name) => [
      `The link "${name}" does not open an excluded site`,
      Effect.fnUntraced(function* refusesLink({ open, click }: Visit) {
        const page = yield* open("excluded-links");
        yield* elementNamed(page, name);
        yield* expectExcluded(
          click(page, name).pipe(
            Effect.catchTag("ContractBroken", (broken) => Effect.die(broken))
          )
        );
      }),
    ])
  ),
  "A page that leads to an excluded site later does not open it":
    Effect.fnUntraced(function* refusesLaterRedirect({ open, look }) {
      yield* open("excluded-later");
      yield* Effect.sleep(laterTextAfterMillis);
      yield* expectExcluded(look);
    }),
  "Each session starts with a clean browser": Effect.fnUntraced(
    function* startsClean({ open }) {
      yield* expectText(yield* open(""), "This is your first visit");
      yield* expectText(yield* open(""), "Welcome back");
    }
  ),
};

const lineOf = <E, R>(name: string, check: Effect.Effect<void, E, R>) =>
  check.pipe(
    Effect.matchCause({
      onSuccess: (): ContractLine => ({ check: name, passed: true }),
      onFailure: (cause): ContractLine => ({
        check: name,
        passed: false,
        detail: String(Cause.squash(cause)),
      }),
    })
  );

const runCheck = (name: string, check: Check, siteOrigin: string) =>
  lineOf(
    name,
    Effect.gen(function* runCheckEffect() {
      const engine = yield* BrowserEngine;
      const session = yield* engine.open(visitor, () => Effect.void);
      yield* check(visitOf(session, siteOrigin));
    }).pipe(Effect.scoped)
  );

const sessionMillis = 200;

const recordsMachineTime = Effect.gen(function* recordsMachineTimeEffect() {
  const engine = yield* BrowserEngine;
  const recorded: number[] = [];
  const startedAt = yield* Clock.currentTimeMillis;
  yield* engine
    .open(visitor, (millis) => Effect.sync(() => recorded.push(millis)))
    .pipe(
      Effect.andThen(Effect.sleep(sessionMillis)),
      Effect.tap(() => expect(recorded.length === 0, "no early row", recorded)),
      Effect.scoped
    );
  const elapsed = (yield* Clock.currentTimeMillis) - startedAt;
  const [machineMillis = 0] = recorded;
  yield* expect(
    recorded.length === 1 &&
      machineMillis >= sessionMillis &&
      machineMillis <= elapsed,
    `one machine time from ${sessionMillis} to ${elapsed} ms`,
    recorded
  );
});

export const runEngineContract = <E, R>(
  siteOrigin: string,
  report: (line: ContractLine) => Effect.Effect<void, E, R>
) =>
  Effect.forEach(
    [
      ...Object.entries(checks).map(([name, check]) =>
        runCheck(name, check, siteOrigin)
      ),
      lineOf(
        "The machine time is recorded one time, when the session ends",
        recordsMachineTime
      ),
    ],
    (line) => Effect.tap(line, report)
  );
