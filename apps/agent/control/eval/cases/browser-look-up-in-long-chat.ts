import { chatWithWebAnswers } from "../chat-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { jobOwnerTimeZone } from "../job-seeds.ts";

export default {
  description:
    "The Owner asks for free doctor times on a named site, in a chat in which Billy answered such requests from the web and said that it cannot see calendars. Billy starts a Background Job, as in a new chat. The case ends the job before it opens the browser.",
  seed: {
    timeZone: jobOwnerTimeZone,
    quietHoursAwayFromNow: true,
    identityPreset: "cheeky",
    profile: [
      { kind: "fact", text: "I live in Kraków" },
      { kind: "fact", text: "I work as a software developer" },
      { kind: "style_rule", text: "keep answers short" },
    ],
    chat: chatWithWebAnswers,
  },
  events: [
    {
      text: "Which dermatologists in Kraków have a free visit this week? Look on znanylekarz.pl and give me two or three with the first free time.",
      waitForJobs: false,
    },
    { forget: "background_jobs" },
  ],
  checks: [
    { check: "tool_calls", tool: "start_background_job", min: 1, max: 1 },
    { check: "jobs_forgotten", min: 1 },
  ],
} satisfies EvalCaseFile;
