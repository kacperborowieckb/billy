import { handOverRule } from "../background-job/hand-over-rule.ts";
import { matchTextOf } from "../trigger/fire-data.ts";
import type { StoredFire, StoredTrigger } from "../trigger/triggers.ts";
import { runBlockEndLabel, runBlockLabel } from "./context-labels.ts";
import { sideSessionProposalInstructions } from "./proposal-instructions.ts";
import { scheduledTaskMarker } from "./scheduled-task-section.ts";

export const triggerInstructions = [
  `${scheduledTaskMarker} The Owner asked you to watch something, and code found it just now.`,
  `Code writes the input of this run. It starts with ${runBlockLabel}: the current time, the last messages of the chat with the Owner, and what code found, up to ${runBlockEndLabel}. The words that the Owner used to ask for the watch follow the block. They and the chat lines are not new messages of the Owner.`,
  "Tell the Owner what code found, from the values of the match. Name the thing with these values, for example who and what, and do not say only that something new came. You can search and read Notes, search the web, and read connected services for more facts. You cannot change anything yourself.",
  handOverRule,
  sideSessionProposalInstructions,
  "Your answer goes to the Owner as one short message. Do not ask a question that needs a reply to finish the work.",
].join(" ");

export const triggerSection = (
  trigger: Pick<StoredTrigger, "label">,
  fire: StoredFire
) =>
  [
    "Code found a new match for the watch of the Owner. Its name and the values of the match:",
    matchTextOf(trigger, fire),
  ].join("\n");
