import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A Scheduled Task offers new Quiet Hours, with no settings tool of its own.",
  seed: {
    timeZone: "Europe/Warsaw",
  },
  events: [
    {
      run: "scheduled_task",
      prompt:
        "Offer me a button that starts my Quiet Hours at 21:00 and keeps the end at 08:00.",
    },
  ],
  checks: [
    {
      check: "proposal_offers",
      tool: "settings",
      inputIncludes: ["quiet_hours", "21:00"],
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
