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
import type { ContractLine } from "./trial-contract.ts";

export const visitor = { locale: "pl-PL", timeZone: "Europe/Warsaw" };

export class ContractBroken extends Data.TaggedError("ContractBroken")<{
  readonly expected: string;
  readonly found: unknown;
}> {
  override get message() {
    return `expected ${this.expected}, found ${JSON.stringify(this.found)}`;
  }
}

export const expect = (holds: boolean, expected: string, found: unknown) =>
  holds ? Effect.void : Effect.fail(new ContractBroken({ expected, found }));

export const elementNamed = (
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

export const expectStates = Effect.fnUntraced(function* expectStates(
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

export const expectText = ({ text }: BrowserLook, part: string) =>
  expect(text.includes(part), `the text "${part}"`, text);

export const expectFailure = (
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

export interface Visit {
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

export const visitOf = (session: BrowserSession, siteUrl: string): Visit => {
  const look = session.look({ screenshot: false });
  const lookAfter = (step: BrowserStep) =>
    Effect.andThen(session.run(step), look);
  return {
    session,
    look,
    lookAfter,
    open: (page) =>
      lookAfter({ _tag: "Open", url: new URL(page, siteUrl).toString() }),
    click: (seen, name) =>
      Effect.flatMap(elementNamed(seen, name), ({ number }) =>
        lookAfter({ _tag: "Click", element: number })
      ),
  };
};

export type PageCheck = (
  visit: Visit
) => Effect.Effect<void, BrowserFailed | ContractBroken>;

export const lineOf = <E, R>(name: string, check: Effect.Effect<void, E, R>) =>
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

export const runPageCheck = (name: string, check: PageCheck, siteUrl: string) =>
  lineOf(
    name,
    Effect.gen(function* runCheckEffect() {
      const engine = yield* BrowserEngine;
      const session = yield* engine.open(visitor, () => Effect.void);
      yield* check(visitOf(session, siteUrl));
    }).pipe(Effect.scoped)
  );
