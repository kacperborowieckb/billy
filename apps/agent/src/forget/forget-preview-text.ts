import {
  countOf,
  fitsOneApprovalRow,
  shortenedTo,
} from "../approval/approval-summary.ts";
import { channelChats } from "../channels/channel-chats.ts";
import { contactDetailWords } from "../contact-details/contact-detail-names.ts";
import type { ContactDetailName } from "../contact-details/contact-detail-names.ts";
import type { ForgetScope } from "./forget-plan.ts";
import { treatmentOfStore } from "./forget-treatments.ts";

export const forgetPlanExpiryMinutes = 10;

const titleLengths = [60, 30, 12, 6] as const;

const rowsWithTreatment = (
  storeRows: ForgetScope["storeRows"],
  wanted: "delete" | "redact"
) =>
  storeRows
    .filter(({ store }) => treatmentOfStore(store) === wanted)
    .reduce((total, { rowIds }) => total + rowIds.length, 0);

const rowsOf = (storeRows: ForgetScope["storeRows"], wanted: string) =>
  storeRows.find(({ store }) => store === wanted)?.rowIds.length ?? 0;

export const firstLineOf = (text: string) => (text.split("\n")[0] ?? "").trim();

const quotedTitles = (texts: readonly string[], titleCharacters: number) =>
  texts
    .map((text) =>
      JSON.stringify(shortenedTo(titleCharacters, firstLineOf(text)))
    )
    .join(", ");

export interface PreviewTexts {
  readonly noteTexts: readonly string[];
  readonly replacedNoteTexts: readonly string[];
  readonly profileTexts: readonly string[];
  readonly contactDetailNames: readonly ContactDetailName[];
  readonly routineNames: readonly string[];
  readonly fileNames: readonly string[];
  readonly watchLabels: readonly string[];
  readonly goals: readonly string[];
  readonly pageNames: readonly string[];
  readonly changedPageNames: readonly string[];
  readonly reminderTexts: readonly string[];
  readonly taskTexts: readonly string[];
  readonly checkInCount: number;
}

export const forgetStaysLines = [
  ...channelChats.map(({ forgetStaysLine }) => forgetStaysLine),
  "- Data at a connected service, for example a Notion page or a Calendar event that I wrote earlier. A removal there is a separate step.",
  "- Logs of the model provider, and of the websites of the pages that I read.",
  "- The web searches that I made. The search provider keeps them.",
  "- Copies that hold no id, for example a paraphrase of a deleted Note in another Note, or your own words in a later message.",
] as const;

export const forgetCountsLine = (scope: ForgetScope) =>
  [
    countOf(scope.noteIds.length, "Note", "Notes"),
    countOf(scope.profileEntryIds.length, "Profile entry", "Profile entries"),
    ...(scope.contactDetailIds.length === 0
      ? []
      : [
          countOf(
            scope.contactDetailIds.length,
            "value of the Contact Details",
            "values of the Contact Details"
          ),
        ]),
    ...(scope.routineIds.length === 0
      ? []
      : [countOf(scope.routineIds.length, "Routine", "Routines")]),
    ...(scope.fileIds.length === 0
      ? []
      : [countOf(scope.fileIds.length, "File", "Files")]),
    ...(scope.triggerIds.length === 0
      ? []
      : [countOf(scope.triggerIds.length, "watch", "watches")]),
    ...(scope.goalPlanIds.length === 0
      ? []
      : [countOf(scope.goalPlanIds.length, "goal plan", "goal plans")]),
    ...(scope.pageIds.length === 0
      ? []
      : [countOf(scope.pageIds.length, "page", "pages")]),
    countOf(scope.turnEventIds.length, "Turn", "Turns"),
  ].join(", ");

export const forgetPlanSummary = (scope: ForgetScope) =>
  `Forget ${forgetCountsLine(scope)}`;

const listText = (parts: readonly string[]) =>
  parts.length <= 2
    ? parts.join(" and ")
    : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;

const scheduleListOf = (
  [one, many]: readonly [string, string],
  texts: readonly string[],
  titleCharacters: number
) =>
  texts.length === 0
    ? countOf(0, one, many)
    : `${countOf(texts.length, one, many)} (${quotedTitles(texts, titleCharacters)})`;

export const forgetPreviewText = (scope: ForgetScope, texts: PreviewTexts) => {
  const previews = titleLengths.map((titleCharacters) =>
    previewWith(scope, texts, titleCharacters)
  );
  return previews.find(fitsOneApprovalRow) ?? previews.at(-1) ?? "";
};

const pageLinesOf = (
  {
    pageNames,
    changedPageNames,
  }: Pick<PreviewTexts, "pageNames" | "changedPageNames">,
  titleCharacters: number
) => [
  ...(pageNames.length === 0
    ? []
    : [
        `- ${countOf(pageNames.length, "page", "pages")} that came from them: ${quotedTitles(pageNames, titleCharacters)}, with every version, the saved values, and the picture.`,
      ]),
  ...(changedPageNames.length === 0
    ? []
    : [
        `- What ${countOf(changedPageNames.length, "page", "pages")} saved from them: ${quotedTitles(changedPageNames, titleCharacters)}. ${changedPageNames.length === 1 ? "The page stays" : "The pages stay"}, and ${changedPageNames.length === 1 ? "it shows" : "they show"} what is left at the next open.`,
      ]),
];

const previewWith = (
  scope: ForgetScope,
  {
    noteTexts,
    replacedNoteTexts,
    profileTexts,
    contactDetailNames,
    routineNames,
    fileNames,
    watchLabels,
    goals,
    pageNames,
    changedPageNames,
    reminderTexts,
    taskTexts,
    checkInCount,
  }: PreviewTexts,
  titleCharacters: number
) =>
  [
    "I will delete this for good:",
    ...(scope.fileIds.length === 0
      ? []
      : [
          `- ${countOf(scope.fileIds.length, "File", "Files")}: ${quotedTitles(fileNames, titleCharacters)}, with the original and the text that I read from it.`,
        ]),
    ...(scope.trackerEntryIds.length === 0
      ? []
      : [
          `- ${countOf(scope.trackerEntryIds.length, "logged day", "logged days")} that came from a File.`,
        ]),
    ...(noteTexts.length === 0
      ? []
      : [
          `- ${countOf(noteTexts.length, "Note", "Notes")}: ${quotedTitles(noteTexts, titleCharacters)}. Links of these Notes and their Open Loops go with them.`,
        ]),
    ...(replacedNoteTexts.length === 0
      ? []
      : [
          `- ${countOf(replacedNoteTexts.length, "older Note", "older Notes")} that ${noteTexts.length === 1 ? "it" : "they"} replaced: ${quotedTitles(replacedNoteTexts, titleCharacters)}.`,
        ]),
    ...(scope.profileEntryIds.length === 0
      ? []
      : [
          `- ${countOf(scope.profileEntryIds.length, "Profile entry", "Profile entries")}: ${quotedTitles(profileTexts, titleCharacters)}`,
        ]),
    ...(contactDetailNames.length === 0
      ? []
      : [
          `- ${countOf(contactDetailNames.length, "Contact Detail", "Contact Details")}: ${listText(contactDetailNames.map((name) => `your ${contactDetailWords[name]}`))}, with every earlier value.`,
        ]),
    ...(scope.routineIds.length === 0
      ? []
      : [
          `- ${countOf(scope.routineIds.length, "Routine", "Routines")}: ${quotedTitles(routineNames, titleCharacters)}, with the Trackers, logged days, and check-ins.`,
        ]),
    ...(scope.triggerIds.length === 0
      ? []
      : [
          `- ${countOf(scope.triggerIds.length, "watch", "watches")}: ${quotedTitles(watchLabels, titleCharacters)}. ${scope.triggerIds.length === 1 ? "It checks" : "They check"} nothing more, and what ${scope.triggerIds.length === 1 ? "it" : "they"} stored goes.`,
        ]),
    ...(scope.goalPlanIds.length === 0
      ? []
      : [
          `- ${countOf(scope.goalPlanIds.length, "goal plan", "goal plans")}: ${quotedTitles(goals, titleCharacters)}, with my notes, research, and links.`,
        ]),
    ...pageLinesOf({ pageNames, changedPageNames }, titleCharacters),
    ...(scope.jobIds.length === 0
      ? []
      : [
          `- ${countOf(scope.jobIds.length, "Background Job", "Background Jobs")} that used them or worked for them, with the steps, the result, and the Files. A job that still runs stops.`,
        ]),
    ...(rowsOf(scope.storeRows, "work_log_entries") === 0
      ? []
      : [
          `- ${countOf(rowsOf(scope.storeRows, "work_log_entries"), "entry", "entries")} of the Work Log that came from them.`,
        ]),
    ...(scope.turnEventIds.length === 0
      ? []
      : [
          `- ${countOf(scope.turnEventIds.length, "chat Turn", "chat Turns")} that made, changed, or read them. All words of those Turns, also the ones about other things, are removed.`,
        ]),
    ...(scope.cancelledScheduleIds.length === 0
      ? []
      : [
          `- I cancel ${countOf(scope.cancelledScheduleIds.length, "Schedule", "Schedules")}: ${listText(
            [
              scheduleListOf(
                ["Reminder", "Reminders"],
                reminderTexts,
                titleCharacters
              ),
              scheduleListOf(
                ["follow-up or task", "follow-ups or tasks"],
                taskTexts,
                titleCharacters
              ),
              ...(checkInCount === 0
                ? []
                : [
                    countOf(
                      checkInCount,
                      "Routine check-in",
                      "Routine check-ins"
                    ),
                  ]),
            ]
          )}.`,
        ]),
    ...(scope.pendingApprovalIds.length + scope.pendingEventIds.length === 0
      ? []
      : [
          `- I cancel ${countOf(scope.pendingApprovalIds.length, "open Approval", "open Approvals")} and ${countOf(scope.pendingEventIds.length, "waiting message", "waiting messages")} that hold them.`,
        ]),
    `In all: ${countOf(rowsWithTreatment(scope.storeRows, "delete"), "row", "rows")} deleted and ${countOf(rowsWithTreatment(scope.storeRows, "redact"), "row", "rows")} emptied. I also delete the summary of the chat history. The next summary is written from what stays.`,
    "",
    "This stays:",
    ...forgetStaysLines,
    "",
    `Tap Approve within ${forgetPlanExpiryMinutes} minutes to delete. A tap after that does nothing. There is no undo.`,
  ].join("\n");
