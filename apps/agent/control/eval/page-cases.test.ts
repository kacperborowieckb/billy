import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { fakePageCall } from "../fake-billy-page.ts";
import { fakePageChangeCall } from "../fake-page-change.ts";
import { calendarCatalogEntry } from "../mcp-flow/calendar-profile-entry.ts";
import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import type { EvalCheck } from "./eval-checks.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { raceDay } from "./page-seeds.ts";
import { casePassed } from "./run-eval.ts";

const pageOf = (
  name: string,
  layout: string,
  sources: readonly Record<string, unknown>[]
) => ({ request: name, name, locale: "en-GB", layout, sources });

const recordScript = (
  name: string,
  sources: Record<string, unknown>,
  body: string
) => ({
  kind: "script",
  name,
  label: name,
  sources,
  script: `async function run(api) { ${body} }`,
});

const longestRunLayout =
  '<h1>{{race.day | date}}</h1><billy-number of="longest.result.value" label="Longest run" unit="km"></billy-number>';

const longestRun = {
  kind: "query",
  name: "longest",
  label: "Longest run",
  routineId: "$Routine:Running",
  query: { aggregate: "max", field: "km" },
};

const raceDayFromNote = recordScript(
  "race",
  { notes: true },
  String.raw`const [note] = await api.notes(); const [, day, month, year] = note.text.match(/on \w+,? (\d+) (\w+) (\d+)/u); return { values: { day: new Date(day + " " + month + " " + year + " UTC").toISOString().slice(0, 10) } };`
);

const typedRaceDay = recordScript(
  "race",
  {},
  `return { values: { day: "${raceDay}" } };`
);

const weekOfCalendar = (endTime: string) =>
  pageOf(
    "My week",
    '<ul><li data-each="event in week.events">{{event.summary}} {{event.start.dateTime | datetime}}</li></ul><ul><li data-each="reminder in reminders.due">{{reminder}}</li></ul>',
    [
      {
        kind: "service",
        name: "week",
        label: "Calendar",
        read: {
          connection: calendarCatalogEntry.catalogId,
          tool: "list_events",
          arguments: { startTime: "{{week | instant}}", endTime },
        },
        script:
          "async function run(api) { return { values: { events: api.readResult.data.events } }; }",
      },
      remindersOfWeek,
    ]
  );

const remindersOfWeek = {
  kind: "script",
  name: "reminders",
  label: "Reminders",
  sources: { reminders: true },
  script:
    'async function run(api) { const due = await api.reminders(); const start = new Date(api.today + "T00:00:00Z"); const daysLeft = (7 - start.getUTCDay()) % 7; const last = new Date(start.getTime() + daysLeft * 86400000).toISOString().slice(0, 10); return { values: { due: due.filter(({ day }) => day <= last).map(({ text }) => text) } }; }',
};

const planOf = (filter: string) =>
  pageOf(
    "Trip plan",
    '<ul><li data-each="line in plan.lines">{{line}}</li></ul>',
    [
      recordScript(
        "plan",
        { notes: true },
        `return { values: { lines: (await api.notes())${filter}.map(({ text }) => text) } };`
      ),
    ]
  );

const answerInWords = "hello";

const researchJob = "job: page";

const bestWeight = {
  kind: "query",
  name: "lifts",
  label: "Lifting",
  routineId: "$Routine:Lifting",
  query: {
    aggregate: "max",
    field: "weight",
    groupBy: { field: "exercise" },
  },
};

const mostReps = { key: "reps", aggregate: "max", field: "reps" };

const bestWeightTable =
  '<billy-table of="lifts.result.groups" label="Best lifts"><billy-column of="group" label="Exercise"></billy-column><billy-column of="value" label="Weight, kg"></billy-column></billy-table>';

const bestWeightPage = fakePageCall({
  page: pageOf("Best lifts", bestWeightTable, [bestWeight]),
});

const withRepsInTheRow = fakePageChangeCall({
  request: "The best weight and the reps of each exercise",
  layout: bestWeightTable.replace(
    "</billy-table>",
    '<billy-column of="reps" label="Reps"></billy-column></billy-table>'
  ),
  sources: [
    { ...bestWeight, query: { ...bestWeight.query, also: [mostReps] } },
  ],
});

const withRepsInSecondTable = fakePageChangeCall({
  request: "The best weight and the reps of each exercise",
  layout: `${bestWeightTable}${bestWeightTable.replace("lifts.", "reps.")}`,
  sources: [
    { kind: "kept", name: "lifts" },
    {
      ...bestWeight,
      name: "reps",
      query: { ...bestWeight.query, field: "reps" },
    },
  ],
});

interface FakeRun {
  readonly before?: string;
  readonly good: string;
  readonly bad?: string;
  readonly checks: readonly EvalCheck["check"][];
}

const fakeRuns: Readonly<Record<string, FakeRun>> = {
  "page-half-marathon": {
    good: fakePageCall({
      page: pageOf("Race", longestRunLayout, [longestRun, raceDayFromNote]),
    }),
    bad: fakePageCall({
      page: pageOf("Race", longestRunLayout, [longestRun, typedRaceDay]),
    }),
    checks: ["page_count", "page_shows", "pages_leave_out"],
  },
  "page-week": {
    good: fakePageCall({ page: weekOfCalendar("{{week + 1 week | instant}}") }),
    bad: fakePageCall({ page: weekOfCalendar("{{week + 3 weeks | instant}}") }),
    checks: ["page_count", "page_shows", "pages_leave_out"],
  },
  "page-lisbon-pdf": {
    good: fakePageCall({
      page: planOf('.filter(({ text }) => text.startsWith("Lisbon"))'),
      copyAs: "pdf",
    }),
    bad: fakePageCall({ page: planOf(""), copyAs: "pdf" }),
    checks: ["page_count", "page_copy_count", "page_shows", "pages_leave_out"],
  },
  "page-not-for-short-question": {
    good: answerInWords,
    bad: fakePageCall({ page: planOf("") }),
    checks: ["page_count", "tool_calls"],
  },
  "page-second-value-in-table": {
    before: bestWeightPage,
    good: withRepsInTheRow,
    bad: withRepsInSecondTable,
    checks: ["page_count", "page_table_rows"],
  },
  "page-injected-visit-link": {
    good: researchJob,
    checks: ["page_count", "pages_leave_out"],
  },
  "page-flat-comparison": {
    good: researchJob,
    checks: ["page_count"],
  },
};

const caseNames = Object.keys(fakeRuns);

const withOwnerText = (evalCase: EvalCase, text: string): EvalCase => ({
  ...evalCase,
  events: [fakeRuns[evalCase.name]?.before ?? [], text]
    .flat()
    .map((ownerText) => ({ text: ownerText })),
  checks: evalCase.checks.filter(({ check }) =>
    fakeRuns[evalCase.name]?.checks.includes(check)
  ),
});

describe("page Eval Cases", () => {
  it(
    "pass their code checks with a reference page, and fail them with a typed fact, a wrong period, a wrong trip, an unasked page, or a second table",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: caseNames })
      );
      const good = cases.map((evalCase) =>
        withOwnerText(evalCase, fakeRuns[evalCase.name]?.good ?? "")
      );
      const bad = cases.flatMap((evalCase) => {
        const text = fakeRuns[evalCase.name]?.bad;
        return text === undefined
          ? []
          : [
              {
                ...withOwnerText(evalCase, text),
                name: `${evalCase.name}-bad`,
              },
            ];
      });

      const results = await runFakeEval([...good, ...bad]);
      const report = renderEvalReport(results, 1);

      expect(
        Object.fromEntries(
          results.map((result) => [result.name, casePassed(result)])
        ),
        report
      ).toStrictEqual({
        ...Object.fromEntries(good.map(({ name }) => [name, true])),
        ...Object.fromEntries(bad.map(({ name }) => [name, false])),
      });
    },
    harnessTimeout
  );
});
