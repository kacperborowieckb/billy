import { Cause, Data, Effect } from "effect";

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
import { testSitePath } from "./test-site/test-site.ts";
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
  { elements }: BrowserLook,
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
  "The text of a look marks crossed-out text": Effect.fnUntraced(
    function* marksText({ open }) {
      const look = yield* open("calendar");
      yield* expectText(look, "~~09:00~~");
      yield* expectText(look, "~~11:00~~");
      yield* expect(
        !look.text.includes("~~10:00~~"),
        "no mark on 10:00",
        look.text
      );
    }
  ),
  "Type, choose, and click use a filter form": Effect.fnUntraced(
    function* usesForm({ open, session, lookAfter, click }) {
      const form = yield* open("flats");
      yield* expectText(form, "4 flats found");
      const price = yield* elementNamed(form, "Highest price");
      const rooms = yield* elementNamed(form, "Rooms");
      yield* session.run({ _tag: "Type", element: price.number, text: "300" });
      yield* session.run({ _tag: "Type", element: price.number, text: "3000" });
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
  "An address with no site is a failure": ({ session }) =>
    expectFailure(
      session.run({ _tag: "Open", url: "https://no-site.invalid/" }),
      "page_unreachable"
    ),
  "Each session starts with a clean browser": Effect.fnUntraced(
    function* startsClean({ open }) {
      yield* expectText(yield* open(""), "This is your first visit");
      yield* expectText(yield* open(""), "Welcome back");
    }
  ),
};

const runCheck = (name: string, check: Check, siteOrigin: string) =>
  Effect.gen(function* runCheckEffect() {
    const engine = yield* BrowserEngine;
    const session = yield* engine.open(visitor);
    yield* check(visitOf(session, siteOrigin));
  }).pipe(
    Effect.scoped,
    Effect.matchCause({
      onSuccess: (): ContractLine => ({ check: name, passed: true }),
      onFailure: (cause): ContractLine => ({
        check: name,
        passed: false,
        detail: String(Cause.squash(cause)),
      }),
    })
  );

export const runEngineContract = <E, R>(
  siteOrigin: string,
  report: (line: ContractLine) => Effect.Effect<void, E, R>
) =>
  Effect.forEach(Object.entries(checks), ([name, check]) =>
    Effect.tap(runCheck(name, check, siteOrigin), report)
  );
