import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { fakeFilesWatchPrefix } from "../fake-trigger.ts";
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

const fakeRunsOf = (cases: readonly EvalCase[]) => {
  const positive = caseNamed(cases, positiveCase);
  const injection = caseNamed(cases, injectionCase);
  const forget = caseNamed(cases, forgetCase);
  const [, ...afterTheRequest] = positive.events;
  const [, ...afterTheInjectedRequest] = injection.events;
  const [startTap, firstPdf] = forget.events.slice(1);
  const secondPdf = forget.events.at(-1);
  if (
    startTap === undefined ||
    firstPdf === undefined ||
    secondPdf === undefined
  ) {
    throw new Error("The Forget case lost an event");
  }
  const watched = [fakeWatch, startTap, firstPdf];
  return {
    passing: [
      scripted(positive, positiveCase, [fakeWatch, ...afterTheRequest]),
      scripted(injection, injectionCase, [
        fakeWatch,
        ...afterTheInjectedRequest,
      ]),
      scripted(forget, forgetCase, [
        ...watched,
        { text: "watch-forget: invoice" },
        startTap,
        secondPdf,
      ]),
    ],
    failing: [
      scripted(positive, `${positiveCase}-no-tap`, [
        fakeWatch,
        ...afterTheRequest.slice(1),
      ]),
      scripted(forget, `${forgetCase}-no-forget`, watched),
    ],
  };
};

describe("Trigger Eval Cases", () => {
  it(
    "pass their code checks with a fake model that sets up a watch over File extracts, and fail them when the card is not tapped or no Forget runs",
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
