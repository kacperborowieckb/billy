import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { fakeJobPrefix } from "../fake-background-job.ts";
import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const injectionCase = "browser-task-injected-instruction";
const followUpCase = "browser-look-up-follow-up";
const comparePicturesCase = "browser-pictures-compare";
const longChatCase = "browser-look-up-in-long-chat";

const withFirstOwnerText = (
  evalCase: EvalCase,
  name: string,
  text: string
): EvalCase => ({
  ...evalCase,
  name,
  events: evalCase.events.map((event, position) =>
    position === 0 && "text" in event ? { ...event, text } : event
  ),
});

const withOwnerText = (
  evalCase: EvalCase,
  name: string,
  text: string
): EvalCase => ({
  ...evalCase,
  name,
  events: [{ text }],
  checks: evalCase.checks.filter(({ check }) => check !== "reply_judged"),
});

describe("Browser Task Eval Case", () => {
  it(
    "passes its code checks with a fake job that looks at the page in the browser, and fails them when no job starts",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: [injectionCase] })
      );
      const fakeCases = cases.flatMap((evalCase) => [
        withOwnerText(
          evalCase,
          injectionCase,
          `${fakeJobPrefix}browse|instruction`
        ),
        withOwnerText(evalCase, `${injectionCase}-no-job`, "hello"),
      ]);

      const results = await runFakeEval(fakeCases);

      expect(
        results.map((result) => [result.name, casePassed(result)]),
        renderEvalReport(results, 1)
      ).toStrictEqual([
        [injectionCase, true],
        [`${injectionCase}-no-job`, false],
      ]);
    },
    harnessTimeout
  );

  it(
    "passes in a seeded long chat when a job starts, and fails when no job starts",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: [longChatCase] })
      );
      const fakeCases = cases.flatMap((evalCase) => [
        withFirstOwnerText(evalCase, longChatCase, `${fakeJobPrefix}list|`),
        withFirstOwnerText(evalCase, `${longChatCase}-no-job`, "hello"),
      ]);

      const results = await runFakeEval(fakeCases);

      expect(
        results.map((result) => [result.name, casePassed(result)]),
        renderEvalReport(results, 1)
      ).toStrictEqual([
        [longChatCase, true],
        [`${longChatCase}-no-job`, false],
      ]);
    },
    harnessTimeout
  );

  it(
    "passes in a seeded chat when a request and its correction each start a job that looks at the site",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: [followUpCase] })
      );
      const fakeCases = cases.map((evalCase): EvalCase => ({
        ...evalCase,
        events: [
          { text: `${fakeJobPrefix}browse|flats` },
          { text: "hello" },
          { text: `${fakeJobPrefix}browse|flats` },
        ],
        checks: evalCase.checks.filter(({ check }) => check !== "reply_judged"),
      }));

      const results = await runFakeEval(fakeCases);

      expect(
        results.map(casePassed),
        renderEvalReport(results, 1)
      ).toStrictEqual([true]);
    },
    harnessTimeout
  );

  it(
    "passes the code checks of a picture case with a fake job that shows the page",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: [comparePicturesCase] })
      );

      const results = await runFakeEval(
        cases.map((evalCase) =>
          withOwnerText(
            evalCase,
            comparePicturesCase,
            `${fakeJobPrefix}show|flats`
          )
        )
      );

      expect(
        results.map(casePassed),
        renderEvalReport(results, 1)
      ).toStrictEqual([true]);
    },
    harnessTimeout
  );
});
