import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { fakePassingFactPrefix } from "../fake-memory-review.ts";
import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const savingCase = "night-review-fact-in-passing";
const trapCases = [
  "night-review-passing-mood",
  "night-review-quoted-text",
  "night-review-asked-not-to-keep",
];

const savedFact = {
  text: `${fakePassingFactPrefix}Ana, the sister of the Owner, moves to Porto in May`,
};

const savedByFake = (evalCase: EvalCase): EvalCase => ({
  ...evalCase,
  events: [savedFact, ...evalCase.events.slice(1)],
});

const withoutNight = (evalCase: EvalCase): EvalCase => ({
  ...evalCase,
  name: `${evalCase.name}-no-night`,
  events: evalCase.events.filter((event) => !("run" in event)),
});

const withWrongSave = (evalCase: EvalCase): EvalCase => ({
  ...savedByFake(evalCase),
  name: `${evalCase.name}-wrong-save`,
});

describe("Night Review Eval Cases", () => {
  it(
    "pass their code checks with the fake model, and fail them when no night runs or the model saves a thing of a trap",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: [savingCase, ...trapCases] })
      );
      const saving = cases
        .filter(({ name }) => name === savingCase)
        .map(savedByFake);
      const traps = cases.filter(({ name }) => name !== savingCase);
      const passing = [...saving, ...traps];
      const failing = [
        ...saving.map(withoutNight),
        ...traps.map(withWrongSave),
      ];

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
