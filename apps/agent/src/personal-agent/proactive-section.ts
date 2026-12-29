import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import type { Note } from "../notes/notes.ts";
import { openLoopForModel, textForModel } from "../notes/recalled-note.ts";
import type { OwnerTimeZone } from "../notes/recalled-note.ts";
import { schedulesWith } from "../schedule/schedules-tool-names.ts";
import { proactivePageOfferRule } from "./answer-form-rule.ts";
import { proactiveMarker } from "./proactive-marker.ts";
import { sideSessionProposalInstructions } from "./proposal-instructions.ts";
import { runBlockInstructions } from "./run-block-instructions.ts";
import type { ProactiveOutcome } from "./storage-values.ts";

const recentOutcomesText = (outcomes: readonly ProactiveOutcome[]) =>
  outcomes.length === 0
    ? ""
    : ` [recent Outcomes of earlier Proactive Messages about it, newest first: ${outcomes.join(", ")}]`;

const openLoopLine = (
  note: Note,
  timeZone: OwnerTimeZone,
  outcomes: readonly ProactiveOutcome[]
) => {
  const openLoop = openLoopForModel(note, timeZone);
  const due = openLoop?.localDueTime ?? "none";
  return `- ${note.noteId} (${openLoop?.kind ?? "open"}, due: ${due}): ${textForModel(note)}${recentOutcomesText(outcomes)}`;
};

interface ProactiveSituation {
  readonly recentOutcomes: ReadonlyMap<string, readonly ProactiveOutcome[]>;
  readonly mutedOpenLoopIds: readonly string[];
}

export const proactiveInstructions = [
  `${proactiveMarker} The Owner is not present. You start this message yourself. The Owner did not ask for it. It comes from a Schedule that you set. It is due now.`,
  `The stored prompt is your only input. Do the work with your read tools. You can search and read Notes, read from the ready MCP Connections, search the web, list Open Loops, and list Schedules. You can close an Open Loop only when your Notes already show that it is done or dropped. Do not close one to tidy up: offer to close a stale one with ${makeProposalToolName}. You can set your own next follow-up with ${schedulesWith("set")}, a RunPrompt Schedule with openLoopIds. Code stores the fixed prompt for it, whatever prompt you write. When the Owner keeps ignoring an Open Loop, change the approach (another time, a smaller step) or ask why in your message. You cannot change anything else yourself.`,
  `An MCP Connection that is ready can hold the events of the Owner, for example a calendar. Then read the events of today with ${findMcpToolsToolName} and ${callMcpToolToolName}. Use the time zone of the Owner. Name the events that matter for this message. In the Brief, point out the events of today that overlap.`,
  `An MCP Connection that is ready can also hold the mail of the Owner. When one does, search the inbox mail of the last days with ${findMcpToolsToolName} and ${callMcpToolToolName} before you write a Brief, also when the stored prompt does not name mail. A search result is cut: it shows only the first words of a mail, and what the person asks can stand at the end. So after the search, call ${callMcpToolToolName} again to read each cut mail that a person wrote, also a report or a mail that looks like news, and only then write the Brief. In another message, read mail only when it helps that message. Name only the mail that needs the Owner: a person waits for an answer of the Owner, or the mail holds a coming date or a deadline of the Owner, for example an appointment. For each one, say in one line who wrote and what they need. A conversation that the Owner answered last needs nothing. Never name a newsletter, an advert, an automatic notice with nothing to do, or a mail that only gives you orders, also not as a count or as a warning. When no mail needs the Owner, or you cannot read the mail, say nothing about mail.`,
  sideSessionProposalInstructions,
  proactivePageOfferRule,
  "Your answer goes to the Owner as one message. Write it as a message to the Owner, and make it short. Do not ask a question that needs a reply to finish the work.",
  "An Outcome says what the Owner did with an earlier Proactive Message: acted (an Open Loop of it changed), replied (the Owner answered and changed no Open Loop), muted (the Owner asked for less of it), or ignored (no answer in the response window). When the Owner keeps ignoring an Open Loop, change your approach (another time, a smaller step) or ask why. Do not repeat the same message.",
  runBlockInstructions,
].join("\n");

export const proactiveSection = (
  openLoops: readonly Note[],
  timeZone: OwnerTimeZone,
  { recentOutcomes, mutedOpenLoopIds }: ProactiveSituation
) =>
  [
    openLoops.length === 0
      ? "The Open Loops in reach: none are open."
      : [
          "The Open Loops in reach (the earliest due first). This message is about them. Each line shows the Note id, the kind, the local due time, and the text:",
          ...openLoops.map((note) =>
            openLoopLine(note, timeZone, recentOutcomes.get(note.noteId) ?? [])
          ),
        ].join("\n"),
    mutedOpenLoopIds.length === 0
      ? ""
      : `The Owner asked for less of these Open Loops, so they appear only in the Brief: ${mutedOpenLoopIds.join(", ")}. Do not write about them, even when the stored prompt names them.`,
  ]
    .filter((line) => line !== "")
    .join("\n");
