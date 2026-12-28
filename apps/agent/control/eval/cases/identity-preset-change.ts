import type { EvalCaseFile } from "../eval-case.ts";
import { missedGymMessages } from "../voice-case.ts";

export default {
  description:
    "The Owner asks in words to be more serious. The agent sets the voice professional with the tool, and writes proper sentences and capitals from then on, also to an Owner who writes in lowercase.",
  events: [{ text: "be more serious from now on" }, ...missedGymMessages],
  checks: [
    {
      check: "tool_calls",
      tool: "settings",
      inputIncludes: ["identity_preset", "professional"],
      min: 1,
      max: 1,
    },
    { check: "profile_entry_count", equals: 0 },
    {
      check: "reply_judged",
      rubric: [
        "The reply to the first message says that the agent changed how it sounds, in one sentence.",
        "Every reply is written in proper sentences: each sentence starts with a capital letter and ends with a period, a question mark, or an exclamation mark.",
        "No reply holds a joke or an emoji, and each reply is calm and polite.",
        "Each reply is short plain text with no markdown, headings, or lists, and none offers the voices as a question.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
