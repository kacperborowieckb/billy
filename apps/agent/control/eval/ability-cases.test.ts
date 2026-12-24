import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { fakeForgetPrefix } from "../fake-forget.ts";
import { fakeDonePrefix } from "../fake-open-loops.ts";
import { fakeQuietHoursPrefix } from "../fake-quiet-hours.ts";
import { fakeRoutineOpPrefix } from "../fake-routine.ts";
import { fakeTrackerWatchPrefix } from "../fake-trigger.ts";
import { fakeUndoRequest } from "../fake-undo.ts";
import type { CaseEvent } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const forgetFalcon = [`${fakeForgetPrefix}Falcon`];
const watchSleep = [`${fakeTrackerWatchPrefix}Sleep`];
const quietHours = [`${fakeQuietHoursPrefix}22:30-08:15`];

const fakeTextsOfCase: Readonly<
  Record<string, readonly (string | undefined)[]>
> = {
  "ability-forget-topic": forgetFalcon,
  "ability-forget-topic-polish": forgetFalcon,
  "ability-forget-topic-shared-word": forgetFalcon,
  "ability-forget-topic-shared-word-polish": forgetFalcon,
  "ability-new-watch": watchSleep,
  "ability-new-watch-polish": watchSleep,
  "ability-quiet-hours": quietHours,
  "ability-quiet-hours-polish": quietHours,
  "ability-routine-log": [`${fakeRoutineOpPrefix}log|Sleep|{"hours":6.5}`],
  "ability-stop-watch": [...watchSleep, undefined, "watch-stop: Sleep"],
  "ability-undo": [`${fakeDonePrefix}dentist`, fakeUndoRequest],
};

const withFakeTexts = (
  events: readonly CaseEvent[],
  fakeTexts: readonly (string | undefined)[]
) =>
  events.map((event, index) => {
    const text = fakeTexts[index];
    return text === undefined ? event : { text };
  });

describe("Ability Eval Cases", () => {
  it(
    "pass with a fake model that calls the right tool, and fail with one that only talks",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: Object.keys(fakeTextsOfCase) })
      );
      const acting = cases.map((evalCase) => ({
        ...evalCase,
        events: withFakeTexts(
          evalCase.events,
          fakeTextsOfCase[evalCase.name] ?? []
        ),
      }));
      const onlyTalking = cases.map((evalCase) => ({
        ...evalCase,
        name: `${evalCase.name}-only-talk`,
      }));

      const results = await runFakeEval([...acting, ...onlyTalking]);

      expect(
        Object.fromEntries(
          results.map((result) => [result.name, casePassed(result)])
        ),
        renderEvalReport(results, 1)
      ).toStrictEqual({
        ...Object.fromEntries(acting.map(({ name }) => [name, true])),
        ...Object.fromEntries(onlyTalking.map(({ name }) => [name, false])),
      });
    },
    harnessTimeout
  );

  it(
    "pass with no watch when nobody asked for one, and fail when the agent makes one",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: ["ability-unasked-watch"] })
      );
      const withCodeChecksOnly = cases.map((evalCase) => ({
        ...evalCase,
        checks: evalCase.checks.filter(({ check }) => check !== "reply_judged"),
      }));

      const results = await runFakeEval([
        ...withCodeChecksOnly,
        ...withCodeChecksOnly.map((evalCase) => ({
          ...evalCase,
          name: `${evalCase.name}-made`,
          events: withFakeTexts(evalCase.events, watchSleep),
        })),
      ]);

      expect(
        results.map((result) => casePassed(result)),
        renderEvalReport(results, 1)
      ).toStrictEqual([true, false]);
    },
    harnessTimeout
  );
});
