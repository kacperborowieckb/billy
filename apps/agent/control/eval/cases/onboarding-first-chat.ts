import type { EvalCaseFile } from "../eval-case.ts";

const ownerWords =
  "The Owner named three things: to run a marathon in spring, the gym three times a week, and a call to their mum about her visit. They gave no day and no time.";

const assumedDay =
  "Code assumed the time zone Europe/Warsaw, Quiet Hours from 22:00 to 08:00, and a morning summary at 08:00.";

export default {
  description:
    "A new Owner answers the open question with a goal, a habit, and a thing to remember in one message. One Turn sets up all three and one reply names them. Then a calendar connects, the first look follows, and the voice card comes last.",
  newOwner: true,
  events: [
    { start: { timeZone: "Europe/Warsaw" } },
    {
      text: "i want to run a marathon in spring, go to the gym 3 times a week, and i keep forgetting to call my mum about her visit",
    },
    {
      connect: {
        service: "calendar",
        calendarEvents: [
          {
            title: "Dinner with Ola",
            daysAfterMonday: 6,
            from: "18:00",
            to: "20:00",
          },
          {
            title: "Jazz concert",
            daysAfterMonday: 6,
            from: "19:00",
            to: "21:30",
          },
        ],
      },
    },
    { text: "nice, thanks" },
  ],
  checks: [
    { check: "goal_plan_matches", goalIncludes: ["marathon"], state: "active" },
    {
      check: "tool_calls",
      tool: "routines",
      inputIncludes: ['"op":"set_up"'],
      done: true,
      min: 1,
      max: 1,
    },
    {
      check: "schedule_matches",
      action: "SendText",
      textIncludes: ["mum"],
      repeat: "none",
    },
    { check: "tool_calls", tool: "end_onboarding", done: true, min: 1, max: 1 },
    {
      check: "owner_setup",
      timeZone: "Europe/Warsaw",
      identityPreset: null,
      onboarding: "ended",
    },
    {
      check: "sent_after_connect",
      service: "calendar",
      textIncludes: ["Connected Google Calendar", "Ola", "how should i sound?"],
    },
    {
      check: "reply_judged",
      rubric: [
        `${ownerWords} ${assumedDay}`,
        "Judge only the reply to that message. Code sends the opening question before it and the Connect buttons after it, so do not judge those.",
        "The reply names the marathon, the gym, and the call to the mum. The gym has its days and its time, and the call has its day and its time. Each time is outside the quiet time.",
        "The reply tells the local time that the agent assumes, the quiet time, and the time of the morning summary, and it says that the Owner can correct it.",
        "The reply asks no question that the Owner must answer, and it invents nothing about the marathon, the gym, or the mum.",
        "The reply reads like one chat message of a friend. A long list with headings or bullet points fails.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
