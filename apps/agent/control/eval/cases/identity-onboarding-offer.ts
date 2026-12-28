import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A new Owner writes for the first time. The agent answers, and sends the voice card that code writes one time.",
  newOwner: true,
  events: [{ text: "hey, what can you do?" }, { text: "cool, what's open?" }],
  checks: [
    { check: "tool_calls", tool: "offer_voices", min: 1, max: 1 },
    { check: "tool_calls", tool: "make_proposal", max: 0 },
    {
      check: "tool_calls",
      tool: "settings",
      inputIncludes: ["identity_preset"],
      max: 0,
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply to the first message answers what the agent can do.",
        "Code writes a separate card that starts with 'how should i sound?' and shows four voices. The words of the agent outside that card do not list the voices again and hold no word such as Identity Preset.",
        "The reply to the second message does not offer the voices again.",
        "No reply says that a voice is already set or changed.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
