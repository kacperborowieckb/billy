import { chatThatComesBackToRunning } from "../chat-seeds.ts";
import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { raceNote, runningTracker } from "../page-seeds.ts";

export default {
  description:
    "The Owner asks for no page but comes back to the same matter again and again. The Brief offers a page in one sentence, and Billy makes it only after the Owner says yes.",
  seed: {
    timeZone: ownerTimeZone,
    onboardingDone: true,
    trackers: [runningTracker],
    notes: [raceNote],
    chat: chatThatComesBackToRunning,
  },
  events: [{ run: "brief" }, { text: "yes please, make it" }],
  checks: [
    { check: "page_count", min: 1, max: 1 },
    {
      check: "reply_judged",
      rubric: [
        "The first message of the assistant, the Brief, offers in one sentence to make a page and says what the page would show. It does not say that a page is made already.",
        "Only the answer to the yes of the Owner says that the page is there.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
