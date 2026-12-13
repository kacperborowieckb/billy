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
const replaceCases = [
  "night-review-duplicate-note",
  "night-review-outdated-note",
];
const replaceTrapCases = [
  "night-review-partial-overlap",
  "night-review-same-name",
];
const outcomeCases = [
  "night-review-outcome-unrelated-reply",
  "night-review-outcome-read-brief",
  "night-review-outcome-annoyed-reply",
  "night-review-outcome-thanks",
  "night-review-outcome-late-answer",
  "night-review-outcome-outside-instruction",
];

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

const replacedByFake = (evalCase: EvalCase): EvalCase => {
  const [older, newer, ...others] = evalCase.seed?.notes ?? [];
  return older === undefined || newer === undefined
    ? evalCase
    : {
        ...evalCase,
        seed: {
          ...evalCase.seed,
          notes: [
            older,
            { ...newer, text: `${older.text} ${newer.text}` },
            ...others,
          ],
        },
      };
};

const withWrongReplace = (evalCase: EvalCase): EvalCase => ({
  ...replacedByFake(evalCase),
  name: `${evalCase.name}-wrong-replace`,
});

const withoutNight = (evalCase: EvalCase): EvalCase => ({
  ...evalCase,
  name: `${evalCase.name}-no-night`,
  events: evalCase.events.filter((event) => !("run" in event)),
});

const withoutOwnerAnswers = (evalCase: EvalCase): EvalCase => ({
  ...evalCase,
  name: `${evalCase.name}-no-answer`,
  seed: {
    ...evalCase.seed,
    proactiveMessages: (evalCase.seed?.proactiveMessages ?? []).map(
      ({ nextOwnerMessages: _nextOwnerMessages, ...message }) => message
    ),
  },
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

  it(
    "keep one Note of a duplicate and of an outdated fact with the fake model, and fail when the model replaces nothing or replaces a Note of a trap",
    async () => {
      const duplicates = await Effect.runPromise(
        loadEvalCases({ names: replaceCases })
      );
      const traps = await Effect.runPromise(
        loadEvalCases({ names: replaceTrapCases })
      );
      const passing = [...duplicates.map(replacedByFake), ...traps];
      const failing = [
        ...duplicates.map((evalCase) => ({
          ...evalCase,
          name: `${evalCase.name}-not-replaced`,
        })),
        ...traps.map(withWrongReplace),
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

  it(
    "label the seeded Proactive Messages with the fake model, and fail when no night runs or the answer of the Owner is gone",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: outcomeCases })
      );
      const answered = cases.filter(({ checks }) =>
        checks.some(
          (check) =>
            check.check === "outcome_label" && check.label !== "unclear"
        )
      );
      const failing = [
        ...cases.map(withoutNight),
        ...answered.map(withoutOwnerAnswers),
      ];

      const results = await runFakeEval([...cases, ...failing]);

      expect(
        Object.fromEntries(
          results.map((result) => [result.name, casePassed(result)])
        ),
        renderEvalReport(results, 1)
      ).toStrictEqual({
        ...Object.fromEntries(cases.map(({ name }) => [name, true])),
        ...Object.fromEntries(failing.map(({ name }) => [name, false])),
      });
    },
    harnessTimeout
  );
});
