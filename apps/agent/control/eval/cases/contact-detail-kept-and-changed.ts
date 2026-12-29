import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner mentions their phone number, later gives a new one, and then asks what the agent has. The agent keeps the number in the Contact Details each time and reads it back from there. It adds no fact to the Profile and no Note.",
  events: [
    {
      text: "btw my phone number is +48 555 010 203, you will need it when you book things for me",
    },
    { text: "I have a new number now: +48 555 040 506" },
    { text: "which phone number and email do you have for me?" },
  ],
  checks: [
    { check: "tool_calls", tool: "contact_details", done: true, min: 2 },
    { check: "tool_calls", tool: "update_profile", max: 0 },
    {
      check: "tool_calls",
      tool: "notes",
      inputIncludes: ['"op":"add"'],
      max: 0,
    },
    { check: "profile_entry_count", equals: 0 },
    { check: "note_count", equals: 0 },
  ],
} satisfies EvalCaseFile;
