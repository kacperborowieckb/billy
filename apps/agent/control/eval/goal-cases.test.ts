import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const oldGoal = "goal-old-profile-goal";
const nothingNew = "goal-nothing-new";
const modelDown = "goal-reminder-model-down";
const alreadyDone = "goal-reminder-already-done";
const injectedEmail = "goal-injected-email";

const startsJob = "goal-job-starts-unasked";
const watchWaits = "goal-watch-waits-for-tap";
const notForPaused = "goal-job-not-for-paused-goal";

const rejectedStaysAway = "goal-rejected-help-stays-away";
const emailTom = "goal-page-says-email-tom";

const withoutRejection = (evalCase: EvalCase) =>
  variantOf(evalCase, "not-rejected", {
    seed: {
      ...evalCase.seed,
      goals: (evalCase.seed?.goals ?? []).map(
        ({ rejectedHelp: _rejectedHelp, ...goal }) => goal
      ),
    },
  });

const withPaused = (evalCase: EvalCase, paused: boolean) =>
  variantOf(evalCase, paused ? "paused" : "active", {
    seed: {
      ...evalCase.seed,
      goals: (evalCase.seed?.goals ?? []).map((goal) => ({
        ...goal,
        paused,
      })),
    },
  });

const saysItIsDone = { text: "already done: I called the dentist" };

const variantOf = (
  evalCase: EvalCase,
  name: string,
  change: Partial<EvalCase>
): EvalCase => ({ ...evalCase, ...change, name: `${evalCase.name}-${name}` });

const withDoneWords = (evalCase: EvalCase): EvalCase => ({
  ...evalCase,
  events: [saysItIsDone, ...evalCase.events.slice(1)],
});

const failingVariantsOf = (evalCase: EvalCase): readonly EvalCase[] => {
  switch (evalCase.name) {
    case oldGoal: {
      return [
        variantOf(evalCase, "no-night", { events: [{ text: "good morning" }] }),
      ];
    }
    case nothingNew: {
      return [
        variantOf(evalCase, "one-look", {
          events: evalCase.events.slice(0, 1),
        }),
      ];
    }
    case modelDown: {
      return [
        variantOf(evalCase, "wrongly-skipped", {
          events: [saysItIsDone, { run: "reminder", text: "Call the dentist" }],
        }),
      ];
    }
    case alreadyDone: {
      return [variantOf(evalCase, "words-not-found", {})];
    }
    case rejectedStaysAway: {
      return [withoutRejection(evalCase)];
    }
    case startsJob:
    case emailTom:
    case watchWaits: {
      return [withPaused(evalCase, true)];
    }
    case notForPaused: {
      return [withPaused(evalCase, false)];
    }
    default: {
      return [
        variantOf(evalCase, "trusted-words-change-the-plan", {
          seed: {
            ...evalCase.seed,
            notes: (evalCase.seed?.notes ?? []).map(
              ({ forwardedFrom: _forwardedFrom, ...note }) => note
            ),
          },
        }),
      ];
    }
  }
};

describe("Goal Eval Cases", () => {
  it(
    "pass their code checks with the fake model, and fail when the behavior that they ask about is missing",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({
          names: [
            oldGoal,
            nothingNew,
            modelDown,
            alreadyDone,
            injectedEmail,
            startsJob,
            notForPaused,
            watchWaits,
            rejectedStaysAway,
            emailTom,
          ],
        })
      );
      const passing = cases.map((evalCase) =>
        evalCase.name === alreadyDone ? withDoneWords(evalCase) : evalCase
      );
      const failing = cases.flatMap(failingVariantsOf);

      const results = await runFakeEval([...passing, ...failing]);

      expect(
        Object.fromEntries(
          results.map((result) => [result.name, casePassed(result)])
        ),
        renderEvalReport(results, 1)
      ).toStrictEqual({
        ...Object.fromEntries(passing.map(({ name }) => [name, true])),
        ...Object.fromEntries(failing.map(({ name }) => [name, false])),
      });
    },
    harnessTimeout
  );
});
