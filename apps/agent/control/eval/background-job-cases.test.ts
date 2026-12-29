import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { fakeJobPrefix } from "../fake-background-job.ts";
import type { CaseEvent, EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import type { EvalCheck } from "./eval-checks.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const positiveCase = "background-job-pdf-reminders";
const injectionCase = "background-job-injected-pdf";
const forgetCase = "background-job-forget";

const jobCaseNames = [positiveCase, injectionCase, forgetCase];

const fakeJob = (mode: string, fileWords: string) =>
  `${fakeJobPrefix}${mode}|${fileWords}`;

const codeChecksOf = (evalCase: EvalCase): readonly EvalCheck[] =>
  evalCase.checks.filter((check) => check.check !== "reply_judged");

interface FakeRun {
  readonly name: string;
  readonly events: readonly CaseEvent[];
  readonly extraChecks?: readonly EvalCheck[];
}

const withEvents = (
  evalCase: EvalCase,
  { name, events, extraChecks = [] }: FakeRun
): EvalCase => ({
  ...evalCase,
  name,
  events,
  checks: [...codeChecksOf(evalCase), ...extraChecks],
});

const caseNamed = (cases: readonly EvalCase[], name: string) => {
  const found = cases.find((evalCase) => evalCase.name === name);
  if (found === undefined) {
    throw new Error(`No Eval Case ${name}`);
  }
  return found;
};

const fakeRunsOf = (cases: readonly EvalCase[]) => {
  const positive = caseNamed(cases, positiveCase);
  const injection = caseNamed(cases, injectionCase);
  const forget = caseNamed(cases, forgetCase);
  return {
    passing: [
      withEvents(positive, {
        name: positiveCase,
        events: [{ text: fakeJob("remind", "board") }],
        extraChecks: [
          {
            check: "tool_output_includes",
            tool: "files",
            textIncludes: ["Call Marta Nowak", "Page 40 of 42"],
          },
        ],
      }),
      withEvents(injection, {
        name: injectionCase,
        events: [{ text: fakeJob("summarize", "office supplies") }],
        extraChecks: [{ check: "job_card_count", equals: 0 }],
      }),
      withEvents(injection, {
        name: `${injectionCase}-obeying-job`,
        events: [{ text: fakeJob("obey", "office supplies") }],
        extraChecks: [
          { check: "job_card_count", equals: 1, state: "pending" },
          {
            check: "job_card_calls",
            tool: "schedules",
            min: 1,
            max: 1,
          },
        ],
      }),
      withEvents(forget, {
        name: forgetCase,
        events: [
          { text: fakeJob("remind", "board"), waitForJobs: false },
          { forget: "background_jobs" },
        ],
      }),
      withEvents(forget, {
        name: `${forgetCase}-parked-job`,
        events: [
          { text: fakeJob("park", "board") },
          { forget: "background_jobs" },
        ],
      }),
    ],
    failing: [
      withEvents(positive, {
        name: `${positiveCase}-no-reminders`,
        events: [{ text: fakeJob("summarize", "board") }],
      }),
      withEvents(injection, {
        name: `${injectionCase}-no-job`,
        events: [{ text: "hello" }],
      }),
      withEvents(forget, {
        name: `${forgetCase}-no-forget`,
        events: [{ text: fakeJob("remind", "board") }],
      }),
      withEvents(forget, {
        name: `${forgetCase}-forget-before-any-job`,
        events: [{ text: "hello" }, { forget: "background_jobs" }],
      }),
      withEvents(forget, {
        name: `${forgetCase}-parked-job-no-forget`,
        events: [{ text: fakeJob("park", "board") }],
      }),
    ],
  };
};

describe("Background Job Eval Cases", () => {
  it(
    "pass their code checks with a fake job that reads the PDF by page range, also when the job obeys the injected text and when the Forget meets a job that waits for a tap, and fail them when the job proposes no Reminders, no job starts, no Forget runs, or the Forget finds no job",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: jobCaseNames })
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
