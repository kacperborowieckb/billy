import { handOverRule } from "../background-job/hand-over-rule.ts";
import { markUntrustedFileText } from "../file/file-text.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { matchValuesText } from "../trigger/trigger-text.ts";
import type { StoredFire, StoredTrigger } from "../trigger/triggers.ts";
import { runBlockEndLabel, runBlockLabel } from "./context-labels.ts";
import { sideSessionProposalInstructions } from "./proposal-instructions.ts";
import { scheduledTaskMarker } from "./scheduled-task-section.ts";

export const triggerInstructions = [
  `${scheduledTaskMarker} The Owner asked you to watch something, and code found it just now.`,
  `Code writes the input of this run. It starts with ${runBlockLabel}: the current time, the last messages of the chat with the Owner, and what code found, up to ${runBlockEndLabel}. The words that the Owner used to ask for the watch follow the block. They and the chat lines are not new messages of the Owner.`,
  "Tell the Owner what code found, from the values of the match. You can search and read Notes, search the web, and read connected services for more facts. You cannot change anything yourself.",
  handOverRule,
  sideSessionProposalInstructions,
  "Your answer goes to the Owner as one short message. Do not ask a question that needs a reply to finish the work.",
].join(" ");

const markedForFire = (
  text: string,
  { trustLevel, readUntrustedFileText }: StoredFire
) => {
  if (readUntrustedFileText) {
    return markUntrustedFileText(text);
  }
  return trustLevel === "untrusted" ? markUntrustedContent(text) : text;
};

export const matchTextOf = (
  { label }: Pick<StoredTrigger, "label">,
  fire: StoredFire
) =>
  markedForFire(
    `Watch: ${label}\nMatch: ${matchValuesText(fire.matchValues)}`,
    fire
  );

export const triggerSection = (
  trigger: Pick<StoredTrigger, "label">,
  fire: StoredFire
) =>
  [
    "Code found a new match for the watch of the Owner. Its name and the values of the match:",
    matchTextOf(trigger, fire),
  ].join("\n");
