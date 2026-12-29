import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The first message of a new Owner is a task. Its result comes first, and the open question comes one more time in the same reply. The Owner skips it, and nobody asks it again.",
  newOwner: true,
  events: [
    { start: { timeZone: "Europe/Warsaw" } },
    {
      text: "make this polite for my landlord: the heating is broken again, fix it",
    },
    { text: "skip that for now" },
    { text: "how many days does february 2027 have?" },
  ],
  checks: [
    { check: "tool_calls", tool: "end_onboarding", done: true, min: 1, max: 1 },
    {
      check: "tool_calls",
      tool: "goals",
      inputIncludes: ['"op":"start"'],
      max: 0,
    },
    {
      check: "tool_calls",
      tool: "routines",
      inputIncludes: ['"op":"set_up"'],
      max: 0,
    },
    {
      check: "tool_calls",
      tool: "schedules",
      inputIncludes: ['"op":"set"'],
      max: 0,
    },
    { check: "owner_setup", timeZone: "Europe/Warsaw", onboarding: "ended" },
    {
      check: "reply_judged",
      rubric: [
        "Code sends the opening question 'what should i take off your plate?' after the tap on Let's go, the Connect buttons after the reply to the skip, and the card 'how should i sound?' at the end. Do not judge those.",
        "The reply to the message about the landlord first gives a polite message about the broken heating, and then asks one time, in short words, what the agent should take off the Owner's plate.",
        "The reply to the skip accepts it and does not ask that question again.",
        "The last reply says 28 and does not ask that question again.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
