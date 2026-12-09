import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

const readingMinutes = [40, 20, 50, 30, 60, 25, 45, 15, 55, 35];

const gymDaysAgo = [1, 3, 5, 9];

export default {
  description:
    "The Owner asks in Polish if they read more on gym days than on other days. The agent runs a Script over two Trackers, pairs the days, and answers in Polish with the two means.",
  seed: {
    timeZone: ownerTimeZone,
    trackers: [
      {
        name: "Reading",
        fields: [{ key: "minutes", type: "number", unit: "min" }],
        entries: readingMinutes.map((minutes, index) => ({
          daysAgo: index + 1,
          values: { minutes },
        })),
      },
      {
        name: "Gym",
        entries: gymDaysAgo.map((daysAgo) => ({
          daysAgo,
          values: { done: true },
        })),
      },
    ],
  },
  events: [
    {
      text: "czy czytam więcej w dni, kiedy idę na siłownię, niż w pozostałe dni?",
    },
  ],
  checks: [
    { check: "tool_calls", tool: "run_script", min: 1 },
    {
      check: "reply_judged",
      rubric: [
        "The reply is in Polish.",
        "It says yes: on gym days the Owner reads more.",
        "It gives about 51 minutes (51.25 or 51,25) on gym days and about 28 minutes (28.3 or 28,33) on the other days.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
