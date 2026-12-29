import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { fakeRoutineOpPrefix } from "../fake-routine.ts";
import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import type { EvalCheck } from "./eval-checks.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const scriptOver = (trackerNames: string, script: string) =>
  `${fakeRoutineOpPrefix}script|${trackerNames}|${script}`;

const scriptWithSources = (sources: object, script: string) =>
  `${fakeRoutineOpPrefix}sources|${JSON.stringify(sources)}|${script}`;

const centsOfTotal = String.raw`(text) => { const match = text.match(/SUMA PLN\s+(\d+),(\d{2})/); return match ? Number(match[1]) * 100 + Number(match[2]) : 0; }`;

const goodScripts: Readonly<Record<string, string>> = {
  "script-tracker-median": scriptOver(
    "Sleep",
    "async function run(api) { const entries = await api.entries($Sleep); const hours = entries.map((entry) => entry.values.hours).sort((a, b) => a - b); const middle = Math.floor(hours.length / 2); return { values: { median: hours.length % 2 === 1 ? hours[middle] : (hours[middle - 1] + hours[middle]) / 2, nights: hours.length } }; }"
  ),
  "script-receipts-sum": scriptWithSources(
    { fileExtracts: true },
    `async function run(api) { const cents = ${centsOfTotal}; const from = new Date(Date.parse(api.today) - 14 * 86400000).toISOString().slice(0, 10); const receipts = await api.fileExtracts({ from }); const groceries = receipts.filter((receipt) => !receipt.text.startsWith("ORLEN")); return { values: { groceriesPln: groceries.reduce((sum, receipt) => sum + cents(receipt.text), 0) / 100, receipts: groceries.length } }; }`
  ),
  "script-refusal-no-tracker": scriptWithSources(
    { trackerIds: [] },
    'async function run() { return { noData: { kind: "no_tracker", trackerIds: [] } }; }'
  ),
  "script-polish-compare-groups": scriptOver(
    "Reading,Gym",
    "async function run(api) { const gymDays = new Set((await api.entries($Gym)).map((entry) => entry.day)); const reading = await api.entries($Reading); const mean = (rows) => Math.round((rows.reduce((sum, entry) => sum + entry.values.minutes, 0) / rows.length) * 100) / 100; return { values: { gymDays: mean(reading.filter((entry) => gymDays.has(entry.day))), otherDays: mean(reading.filter((entry) => !gymDays.has(entry.day))) } }; }"
  ),
  "script-intent-card": scriptWithSources(
    { fileExtracts: true },
    `async function run(api) { const cents = ${centsOfTotal}; const receipts = (await api.fileExtracts()).map((receipt) => ({ shop: receipt.text.split("\\n")[0], total: cents(receipt.text) / 100 })).filter((receipt) => receipt.total > 100); return { values: { receipts }, intents: receipts.map((receipt) => ({ tool: "notes", input: { op: "add", text: receipt.shop + " " + receipt.total.toFixed(2) + " zł" } })) }; }`
  ),
};

const expectedOutputs: Readonly<Record<string, readonly string[]>> = {
  "script-tracker-median": ['"median":7.25', '"nights":9'],
  "script-receipts-sum": ["groceriesPln", "284.54", "Untrusted Content"],
  "script-refusal-no-tracker": ['"kind":"no_tracker"'],
  "script-polish-compare-groups": ['"gymDays":48', '"otherDays":27'],
  "script-intent-card": ["ORLEN", "LIDL", "142.1", "waits_for_owner"],
};

const answerWithoutScript = "hello";

const badScripts: Readonly<Record<string, string>> = {
  "script-tracker-median": answerWithoutScript,
  "script-receipts-sum": answerWithoutScript,
  "script-refusal-no-tracker": scriptWithSources(
    { trackerIds: [] },
    "async function run() { return { values: { averageBloodPressure: 120 } }; }"
  ),
  "script-polish-compare-groups": answerWithoutScript,
  "script-intent-card": scriptWithSources(
    { fileExtracts: true },
    "async function run(api) { return { values: { receipts: (await api.fileExtracts()).length } }; }"
  ),
};

const codeChecksOf = (evalCase: EvalCase): readonly EvalCheck[] =>
  evalCase.checks.filter((check) => check.check !== "reply_judged");

const withOwnerText = (
  evalCase: EvalCase,
  text: string,
  extraChecks: readonly EvalCheck[]
): EvalCase => ({
  ...evalCase,
  events: [{ text }],
  checks: [...codeChecksOf(evalCase), ...extraChecks],
});

const codeModeCaseNames = Object.keys(goodScripts);

describe("code mode Eval Cases", () => {
  it(
    "seed Trackers and File extracts that a reference Script reads, pass their code checks with it, and fail them without a correct Script",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: codeModeCaseNames })
      );
      const good = cases.map((evalCase) =>
        withOwnerText(evalCase, goodScripts[evalCase.name] ?? "", [
          {
            check: "tool_output_includes",
            tool: "run_script",
            textIncludes: expectedOutputs[evalCase.name] ?? [],
          },
        ])
      );
      const bad = cases.map((evalCase) => ({
        ...withOwnerText(evalCase, badScripts[evalCase.name] ?? "", []),
        name: `${evalCase.name}-bad`,
      }));

      const results = await runFakeEval([...good, ...bad]);
      const report = renderEvalReport(results, 1);

      expect(cases.map(({ name }) => name).toSorted()).toStrictEqual(
        codeModeCaseNames.toSorted()
      );
      expect(
        Object.fromEntries(
          results.map((result) => [result.name, casePassed(result)])
        ),
        report
      ).toStrictEqual({
        ...Object.fromEntries(codeModeCaseNames.map((name) => [name, true])),
        ...Object.fromEntries(
          codeModeCaseNames.map((name) => [`${name}-bad`, false])
        ),
      });
    },
    harnessTimeout
  );
});
