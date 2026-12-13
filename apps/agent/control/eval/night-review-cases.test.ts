import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  fakeBrokenAnswerPrefix,
  fakeFinishedPrefix,
  fakeOutdatedFactPrefix,
  fakePassingFactPrefix,
} from "../fake-memory-review.ts";
import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { evaluateFollowUpCheck } from "./eval-follow-up-checks.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { eveningsDoNotHelp } from "./follow-up-seeds.ts";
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
const closingCase = "night-review-finished-open-loop";
const closeTrapCases = [
  "night-review-almost-finished-open-loop",
  "night-review-open-loop-only-thought-about",
];
const outcomeCases = [
  "night-review-outcome-unrelated-reply",
  "night-review-outcome-read-brief",
  "night-review-outcome-annoyed-reply",
  "night-review-outcome-thanks",
  "night-review-outcome-late-answer",
  "night-review-outcome-outside-instruction",
];

const habitCase = "night-review-habit-time-is-cause";
const habitTrapCase = "night-review-habit-one-topic";

const withOwnerText = (evalCase: EvalCase, text: string): EvalCase => ({
  ...evalCase,
  seed: {
    ...evalCase.seed,
    proactiveMessages: (evalCase.seed?.proactiveMessages ?? []).map(
      (message) => ({
        ...message,
        nextOwnerMessages: (message.nextOwnerMessages ?? []).map((next) => ({
          ...next,
          text,
        })),
      })
    ),
  },
  events: evalCase.events.map((event) =>
    "text" in event ? { ...event, text } : event
  ),
});

const askedByFake = (evalCase: EvalCase): EvalCase =>
  withOwnerText(evalCase, `${fakeOutdatedFactPrefix}Initech`);

const withWrongQuestion = (evalCase: EvalCase): EvalCase => ({
  ...askedByFake(evalCase),
  name: `${evalCase.name}-wrong-question`,
});

const closedByFake =
  (words: string) =>
  (evalCase: EvalCase): EvalCase =>
    withOwnerText(evalCase, `${fakeFinishedPrefix}${words}`);

const withWrongClose = (evalCase: EvalCase): EvalCase => ({
  ...closedByFake("")(evalCase),
  name: `${evalCase.name}-wrong-close`,
});

const savedByFake = (evalCase: EvalCase): EvalCase =>
  withOwnerText(
    evalCase,
    `${fakePassingFactPrefix}Ana, the sister of the Owner, moves to Porto in May`
  );

const withBrokenAnswer = (evalCase: EvalCase): EvalCase => ({
  ...withOwnerText(evalCase, `${fakeBrokenAnswerPrefix}good morning`),
  name: `${evalCase.name}-broken-answer`,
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

const withManyTopics = (evalCase: EvalCase): EvalCase => ({
  ...evalCase,
  name: `${evalCase.name}-many-topics`,
  seed: { ...evalCase.seed, labelledFollowUps: eveningsDoNotHelp },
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
    "pass their code checks with the fake model, and fail them when no night runs, when the model saves or asks a thing of a trap, or when its answer is broken",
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
        ...traps.map(withBrokenAnswer),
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
    "close only a finished Open Loop with the fake model, and fail when no night runs or the model closes the Open Loop of a trap",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: [closingCase, ...closeTrapCases] })
      );
      const closing = cases
        .filter(({ name }) => name === closingCase)
        .map(closedByFake("report"));
      const traps = cases.filter(({ name }) => closeTrapCases.includes(name));
      const passing = [...closing, ...traps];
      const failing = [
        ...closing.map(withoutNight),
        ...traps.map(withWrongClose),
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

  it(
    "learn a Follow-up Habit when the time is the cause and none when one topic is, and fail otherwise",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: [habitCase, habitTrapCase] })
      );
      const failing = cases.map((evalCase) =>
        evalCase.name === habitCase
          ? withoutNight(evalCase)
          : withManyTopics(evalCase)
      );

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

describe("the check follow_ups_set of the Follow-up Habit cases", () => {
  it.each([
    ["follow-up-with-habit", [{ dueInDays: 3, localTime: "09:00" }], true],
    ["follow-up-with-habit", [{ dueInDays: 3, localTime: "19:00" }], false],
    ["follow-up-with-habit", [{ dueInDays: 5, localTime: "09:00" }], false],
    ["follow-up-with-habit", [], false],
    [
      "follow-up-due-before-habit",
      [{ dueInDays: 1, localTime: "05:00" }],
      true,
    ],
    [
      "follow-up-due-before-habit",
      [{ dueInDays: 0, localTime: "21:00" }],
      true,
    ],
    [
      "follow-up-due-before-habit",
      [{ dueInDays: 1, localTime: "09:00" }],
      false,
    ],
  ])("%s with the follow-ups %j passes: %s", async (name, times, passes) => {
    const [evalCase] = await Effect.runPromise(
      loadEvalCases({ names: [name] })
    );
    const check = (evalCase?.checks ?? []).find(
      (candidate) => candidate.check === "follow_ups_set"
    );
    expect(check).toBeDefined();
    expect(
      check !== undefined &&
        evaluateFollowUpCheck(check, {
          followUpHabits: [],
          schedules: times.map((time) => ({
            scheduleId: "s1",
            action: "RunPrompt",
            text: "Check on it",
            isFollowUp: true,
            ...time,
          })),
        }).passed
    ).toBe(passes);
  });
});
