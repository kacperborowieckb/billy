import { countOf, shortenedTo } from "../approval/approval-summary.ts";
import { storageManifest } from "../storage-manifest/storage-manifest.ts";
import type { ForgetScope } from "./forget-plan.ts";

export const forgetPlanExpiryMinutes = 10;

const maxShownTitles = 10;

const maxTitleCharacters = 60;

const treatmentOfStore = (store: string) => {
  const entry = storageManifest.find(
    ({ store: candidate }) =>
      candidate.kind === "table" &&
      candidate.database === "personal-agent" &&
      candidate.name === store
  );
  const { treatment, thenRow } = entry?.forget ?? {};
  return treatment === "cancel" ? thenRow : treatment;
};

const rowsWithTreatment = (
  storeRows: ForgetScope["storeRows"],
  wanted: "delete" | "redact"
) =>
  storeRows
    .filter(({ store }) => treatmentOfStore(store) === wanted)
    .reduce((total, { rowIds }) => total + rowIds.length, 0);

export const titleOfText = (text: string) =>
  shortenedTo(maxTitleCharacters, (text.split("\n")[0] ?? "").trim());

const quotedTitles = (titles: readonly string[], total: number) => {
  const shown = titles
    .slice(0, maxShownTitles)
    .map((title) => JSON.stringify(title));
  const more = total - shown.length;
  return more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
};

export interface PreviewTexts {
  readonly noteTitles: readonly string[];
  readonly profileTexts: readonly string[];
  readonly reminderCount: number;
  readonly taskCount: number;
}

export const forgetStaysLines = [
  "- The messages in your Telegram chat. I cannot delete old messages for sure. You can delete them in Telegram.",
  "- Data at a connected service, for example a Notion page or a Calendar event that I wrote earlier. A removal there is a separate step.",
  "- Logs of the model provider and of the search provider.",
  "- Copies that hold no id, for example a paraphrase of a deleted Note in another Note, or your own words in a later message.",
] as const;

export const forgetCountsLine = (scope: ForgetScope) =>
  `${countOf(scope.noteIds.length, "Note", "Notes")}, ${countOf(scope.profileEntryIds.length, "Profile entry", "Profile entries")}, ${countOf(scope.turnEventIds.length, "Turn", "Turns")}`;

export const forgetPlanSummary = (scope: ForgetScope) =>
  `Forget ${forgetCountsLine(scope)}`;

export const forgetPreviewText = (
  scope: ForgetScope,
  { noteTitles, profileTexts, reminderCount, taskCount }: PreviewTexts
) =>
  [
    "I will delete this for good:",
    ...(scope.noteIds.length === 0
      ? []
      : [
          `- ${countOf(scope.noteIds.length, "Note", "Notes")}: ${quotedTitles(noteTitles, scope.noteIds.length)}. Links of these Notes and their Open Loops go with them.`,
        ]),
    ...(scope.profileEntryIds.length === 0
      ? []
      : [
          `- ${countOf(scope.profileEntryIds.length, "Profile entry", "Profile entries")}: ${quotedTitles(profileTexts, scope.profileEntryIds.length)}`,
        ]),
    ...(scope.turnEventIds.length === 0
      ? []
      : [
          `- ${countOf(scope.turnEventIds.length, "chat Turn", "chat Turns")} that made, changed, or read them. All words of those Turns, also the ones about other things, are removed.`,
        ]),
    ...(scope.cancelledScheduleIds.length === 0
      ? []
      : [
          `- I cancel ${countOf(scope.cancelledScheduleIds.length, "Schedule", "Schedules")}: ${countOf(reminderCount, "Reminder", "Reminders")} and ${countOf(taskCount, "follow-up or task", "follow-ups or tasks")}.`,
        ]),
    ...(scope.pendingApprovalIds.length + scope.pendingEventIds.length === 0
      ? []
      : [
          `- I cancel ${countOf(scope.pendingApprovalIds.length, "open Approval", "open Approvals")} and ${countOf(scope.pendingEventIds.length, "waiting message", "waiting messages")} that hold them.`,
        ]),
    `In all: ${countOf(rowsWithTreatment(scope.storeRows, "delete"), "row", "rows")} deleted and ${countOf(rowsWithTreatment(scope.storeRows, "redact"), "row", "rows")} emptied.`,
    "",
    "This stays:",
    ...forgetStaysLines,
    "",
    `Tap Approve within ${forgetPlanExpiryMinutes} minutes to delete. A tap after that does nothing. There is no undo.`,
  ].join("\n");
