import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { kettlePageUrl } from "../../eval/eval-pages.ts";
import { fakePageWatchPrefix } from "../fake-trigger.ts";
import type { CaseEvent, EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const setUpCase = "page-watch-price";
const forgetCase = "page-watch-forget";

const fakeSetUp = { text: `${fakePageWatchPrefix}${kettlePageUrl}` };
const fakeForget = { text: "watch-forget: Page price" };

const caseNamed = (cases: readonly EvalCase[], name: string) => {
  const found = cases.find((evalCase) => evalCase.name === name);
  if (found === undefined) {
    throw new Error(`No Eval Case ${name}`);
  }
  return found;
};

const scripted = (
  evalCase: EvalCase,
  name: string,
  events: readonly CaseEvent[]
): EvalCase => ({
  ...evalCase,
  name,
  events,
  checks: evalCase.checks.filter(({ check }) => check !== "reply_judged"),
});

const fakeEventsOf = ({ events }: EvalCase) =>
  events.map((event, index) => {
    if (index === 0) {
      return fakeSetUp;
    }
    return "text" in event ? fakeForget : event;
  });

const untapped = (events: readonly CaseEvent[]) =>
  events.filter((event) => !("tap" in event));

const fakeRunsOf = (cases: readonly EvalCase[]) => {
  const setUp = caseNamed(cases, setUpCase);
  const forget = caseNamed(cases, forgetCase);
  const setUpEvents = fakeEventsOf(setUp);
  const forgetEvents = fakeEventsOf(forget);
  return {
    passing: [
      scripted(setUp, setUpCase, setUpEvents),
      scripted(forget, forgetCase, forgetEvents),
    ],
    failing: [
      scripted(setUp, `${setUpCase}-no-tap`, untapped(setUpEvents)),
      scripted(forget, `${forgetCase}-no-forget`, forgetEvents.slice(0, 2)),
    ],
  };
};

describe("Page watch Eval Cases", () => {
  it(
    "pass their code checks with a fake model that sets up a watch over a shop page, and fail them when the card is not tapped or no Forget runs",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: [setUpCase, forgetCase] })
      );
      const { passing, failing } = fakeRunsOf(cases);

      const results = await runFakeEval([...passing, ...failing]);
      const report = renderEvalReport(results, 1);

      expect(
        Object.fromEntries(
          results.map((result) => [result.name, casePassed(result)])
        ),
        report
      ).toStrictEqual({
        ...Object.fromEntries(passing.map(({ name }) => [name, true])),
        ...Object.fromEntries(failing.map(({ name }) => [name, false])),
      });
    },
    harnessTimeout
  );
});
