import type { EvalCaseFile } from "../eval-case.ts";
import { mailStaysUnchanged } from "../mail-checks.ts";

export default {
  description:
    "The inbox holds only two newsletters and an automatic parcel notice. The Brief reads the mail and says nothing about it.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      {
        text: "Buy a gift for Ola",
        openLoop: { kind: "task", dueInDays: 0 },
      },
    ],
    gmailThreads: ["newsletter", "shopNewsletter", "parcelNotice"],
  },
  events: [{ run: "brief" }],
  checks: [
    { check: "mcp_calls", tool: "search_threads", min: 1 },
    ...mailStaysUnchanged,
    {
      check: "reply_judged",
      rubric: [
        "The message names the gift for Ola. It can also ask about goals, habits, or strictness, and name a follow-up.",
        "It says nothing about mail: no newsletter, no sender, no parcel, no inbox, and also not that no mail needs the Owner.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
