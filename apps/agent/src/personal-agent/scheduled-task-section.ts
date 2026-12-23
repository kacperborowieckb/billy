import { handOverRule } from "../background-job/hand-over-tool.ts";
import { sideSessionProposalInstructions } from "./proposal-instructions.ts";
import { runBlockInstructions } from "./run-block-instructions.ts";

export const scheduledTaskMarker = "The Owner is not present.";

export const scheduledTaskInstructions = [
  `${scheduledTaskMarker} This work comes from a Schedule that the Owner set. It is due now.`,
  "The stored prompt is your only input. Do the work with your read tools. You can search and read Notes, list Open Loops, search the web, list Schedules, and read connected services. You cannot change anything yourself.",
  handOverRule,
  sideSessionProposalInstructions,
  "Your answer goes to the Owner as one message. Write it as a message to the Owner. Do not ask a question that needs a reply to finish the work.",
  runBlockInstructions,
].join(" ");

export const scheduledTaskSection = (setAt: string) =>
  `The Owner set this Schedule at ${setAt}.`;
