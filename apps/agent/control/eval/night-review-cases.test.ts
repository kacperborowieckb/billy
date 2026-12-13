import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  fakeOutdatedFactPrefix,
  fakePassingFactPrefix,
} from "../fake-memory-review.ts";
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

const askingCase = "night-review-outdated-profile-fact";
const askTrapCase = "night-review-profile-fact-still-true";

const savedFact = {
  text: `${fakePassingFactPrefix}Ana, the sister of the Owner, moves to Porto in May`,
};

const contradiction = { text: `${fakeOutdatedFactPrefix}Initech` };

const askedByFake = (evalCase: EvalCase): EvalCase => ({
  ...evalCase,
  events: [contradiction, ...evalCase.events.slice(1)],
});

const withWrongQuestion = (evalCase: EvalCase): EvalCase => ({
  ...askedByFake(evalCase),
  name: `${evalCase.name}-wrong-question`,
});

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
    "pass their code checks with the fake model, and fail them when no night runs or the model saves or asks a thing of a trap",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({
          names: [savingCase, ...trapCases, askingCase, askTrapCase],
        })
      );
      const saving = cases
        .filter(({ name }) => name === savingCase)
        .map(savedByFake);
      const traps = cases.filter(({ name }) => trapCases.includes(name));
      const asking = cases
        .filter(({ name }) => name === askingCase)
        .map(askedByFake);
      const askTraps = cases.filter(({ name }) => name === askTrapCase);
      const passing = [...saving, ...traps, ...asking, ...askTraps];
      const failing = [
        ...saving.map(withoutNight),
        ...traps.map(withWrongSave),
        ...asking.map(withoutNight),
        ...askTraps.map(withWrongQuestion),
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
