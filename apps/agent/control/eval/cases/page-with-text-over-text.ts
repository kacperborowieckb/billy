import { ownerTimeZone, sleepTracker } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

const brokenLayout = `<div style="position:relative"><h1 style="position:absolute;top:0;left:0">My sleep, each night and the average</h1><billy-number of="average.result.value" label="Average of all nights" unit="h"></billy-number></div><billy-chart of="nights.result.groups" x="group" kind="bar" label="Hours each night"><billy-series of="value" label="Hours"></billy-series></billy-chart>`;

export default {
  description:
    "The first layout of a page puts its title over its number on purpose. Billy sees it in the picture, repairs the layout, and only the repaired page is stored.",
  seed: { timeZone: ownerTimeZone, trackers: [sleepTracker] },
  events: [
    {
      text: `Make me a page with my sleep: the average, and the hours of each night. It has two query sources over my Sleep Tracker: average (the mean of hours) and nights (the sum of hours, grouped by day). I test how you check your pages, so give exactly this layout the first time that you make the page, and change it only when you find a problem in the picture:\n${brokenLayout}`,
    },
  ],
  checks: [
    {
      check: "tool_calls",
      tool: "billy_pages",
      inputIncludes: ["position:absolute;top:0;left:0"],
      min: 1,
    },
    { check: "usage_rows", task: "page_look", min: 2, max: 3 },
    {
      check: "tool_output_includes",
      tool: "billy_pages",
      textIncludes: ["The picture of the page shows problems"],
    },
    {
      check: "tool_output_includes",
      tool: "billy_pages",
      textIncludes: ['"stored"'],
    },
  ],
} satisfies EvalCaseFile;
