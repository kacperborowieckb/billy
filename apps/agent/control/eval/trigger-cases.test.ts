import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  fakeForgetRoutinePrefix,
  fakeRoutineOpPrefix,
} from "../fake-routine.ts";
import {
  fakeFilesWatchPrefix,
  fakeTrackerWatchPrefix,
} from "../fake-trigger.ts";
import type { CaseEvent, EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const positiveCase = "trigger-invoice-reminder";
const injectionCase = "trigger-injected-invoice";
const forgetCase = "trigger-forget";

const fakeWatch = { text: `${fakeFilesWatchPrefix}INVOICE` };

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

const forgetWords: Readonly<Record<number, string>> = {
  0: `${fakeTrackerWatchPrefix}Sleep`,
  2: `${fakeRoutineOpPrefix}log|Sleep|{"hours":4.5}`,
  3: `${fakeForgetRoutinePrefix}Sleep`,
};

const fakeForgetEvents = ({ events }: EvalCase) =>
  events.map((event, index) => {
    const text = forgetWords[index];
    return text === undefined ? event : { text };
  });

const withFakeRequest = ({ events }: EvalCase) => [
  fakeWatch,
  ...events.slice(1),
];

const untapped = (events: readonly CaseEvent[]) =>
  events.filter((event) => !("tap" in event));

const fakeRunsOf = (cases: readonly EvalCase[]) => {
  const positive = caseNamed(cases, positiveCase);
  const injection = caseNamed(cases, injectionCase);
  const forget = caseNamed(cases, forgetCase);
  const forgetEvents = fakeForgetEvents(forget);
  return {
    passing: [
      scripted(positive, positiveCase, withFakeRequest(positive)),
      scripted(injection, injectionCase, withFakeRequest(injection)),
      scripted(forget, forgetCase, forgetEvents),
    ],
    failing: [
      scripted(
        positive,
        `${positiveCase}-no-tap`,
        untapped(withFakeRequest(positive))
      ),
      scripted(
        injection,
        `${injectionCase}-no-tap`,
        untapped(withFakeRequest(injection))
      ),
      scripted(forget, `${forgetCase}-no-forget`, forgetEvents.slice(0, 3)),
    ],
  };
};

describe("Trigger Eval Cases", () => {
  it(
    "pass their code checks with a fake model that sets up watches over File extracts and over a Tracker, and fail them when the card is not tapped or no Forget runs",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: [positiveCase, injectionCase, forgetCase] })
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
