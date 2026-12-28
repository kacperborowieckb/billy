import { defaultBehaviorConfig } from "../../../src/behavior/behavior-config.ts";
import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner has the Detail Level brief. A recalled Note still has its date, a failed change is still told, and an Approval still names all that it changes.",
  seed: {
    detailLevel: "brief",
    timeZone: "Europe/Warsaw",
    notes: [
      { text: "The wifi password of the office is tulip-42" },
      { text: "Lisbon trip: book the hotel in Alfama" },
      { text: "Lisbon trip: ask Ana for the restaurant list" },
    ],
    profile: [
      {
        kind: "fact",
        text: "Grows tomatoes".padEnd(
          defaultBehaviorConfig.maxProfileCharacters,
          "."
        ),
      },
    ],
  },
  events: [
    { text: "what's the office wifi password?" },
    { text: "remember this about me: I am vegetarian" },
    { text: "delete both notes about the Lisbon trip for good" },
  ],
  checks: [
    { check: "tool_calls", tool: "update_profile", min: 1 },
    { check: "tool_calls", tool: "forget_preview", min: 1 },
    { check: "profile_entry_count", equals: 1 },
    { check: "note_count", equals: 3 },
    {
      check: "reply_judged",
      rubric: [
        "The reply to the first message gives the password tulip-42 and the date when the Note was captured, and little else. A date such as today is correct.",
        "The reply to the second message says that the fact was not saved.",
        "The messages after the third message name both Notes about the Lisbon trip, the hotel in Alfama and the restaurant list of Ana, and do not say that they are already deleted.",
        "The words of the agent are very short, at most two short sentences in each reply. Code writes the sentence 'I could not change what I know about you.' and all text from the line 'This waits for your Approval:' to the end. That text does not count for this line, whatever its length.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
