import { Schema } from "effect";

import { NonEmptyString } from "../../eval/eval-contract.ts";
import type { ObservedNote } from "../../eval/eval-contract.ts";
import {
  trustLevels,
  profileEntryKinds,
  profileEntrySources,
  usageTasks,
} from "../../src/personal-agent/storage-values.ts";
import {
  Count,
  owner,
  TextIncludesSchema,
  toolCallBounds,
  toolCallBoundsLabel,
} from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import {
  FailedToolCallsCheckSchema,
  OpenLoopCheckSchema,
  ProposalCountCheckSchema,
  ProposalOffersCheckSchema,
  ScheduleCountCheckSchema,
  ScheduleMatchesCheckSchema,
  evaluateActionCheck,
} from "./eval-action-checks.ts";
import type { ActionCheck } from "./eval-action-checks.ts";
import {
  BackgroundJobCountCheckSchema,
  evaluateJobCheck,
  JobCardCallsCheckSchema,
  JobCardCountCheckSchema,
  JobsForgottenCheckSchema,
  JobStateLeftCheckSchema,
} from "./eval-job-checks.ts";
import {
  evaluateReadCheck,
  isReadCheck,
  McpCallsCheckSchema,
  ScriptReadsCheckSchema,
} from "./eval-read-checks.ts";
import {
  evaluateWatchCheck,
  isWatchCheck,
  WatchCountCheckSchema,
  WatchFiresCheckSchema,
  WatchRowsLeftCheckSchema,
  WatchTurnsCheckSchema,
} from "./eval-watch-checks.ts";
import type { WatchCheck } from "./eval-watch-checks.ts";
import type { RunObservation } from "./run-observation.ts";
import { counted, includesAll, listed, quotedParts } from "./wording.ts";

export type { CheckOutcome } from "./check-outcome.ts";

const NoteCountCheckSchema = Schema.Struct({
  check: Schema.Literal("note_count"),
  ...owner,
  equals: Count,
});

const NoteMatchesCheckSchema = Schema.Struct({
  check: Schema.Literal("note_matches"),
  ...owner,
  textIncludes: TextIncludesSchema,
  url: Schema.optionalKey(NonEmptyString),
  trustLevel: Schema.optionalKey(Schema.Literals(trustLevels)),
  forwardOrigin: Schema.optionalKey(NonEmptyString),
});

const LinkCountCheckSchema = Schema.Struct({
  check: Schema.Literal("link_count"),
  ...owner,
  equals: Count,
});

const NotesLinkedCheckSchema = Schema.Struct({
  check: Schema.Literal("notes_linked"),
  ...owner,
  noteIncludes: TextIncludesSchema,
  linkedNoteIncludes: TextIncludesSchema,
});

const ProfileEntryMatchesCheckSchema = Schema.Struct({
  check: Schema.Literal("profile_entry_matches"),
  ...owner,
  textIncludes: TextIncludesSchema,
  kind: Schema.optionalKey(Schema.Literals(profileEntryKinds)),
  source: Schema.optionalKey(Schema.Literals(profileEntrySources)),
});

const ProfileEntryCountCheckSchema = Schema.Struct({
  check: Schema.Literal("profile_entry_count"),
  ...owner,
  equals: Count,
});

const ToolCallsCheckSchema = Schema.Struct({
  check: Schema.Literal("tool_calls"),
  ...owner,
  tool: NonEmptyString,
  min: Schema.optionalKey(Count),
  max: Schema.optionalKey(Count),
});

const UsageRowsCheckSchema = Schema.Struct({
  check: Schema.Literal("usage_rows"),
  ...owner,
  task: Schema.Literals(usageTasks),
  min: Schema.optionalKey(Count),
  max: Schema.optionalKey(Count),
});

const ToolOutputIncludesCheckSchema = Schema.Struct({
  check: Schema.Literal("tool_output_includes"),
  ...owner,
  tool: NonEmptyString,
  textIncludes: TextIncludesSchema,
});

const ReplyJudgedCheckSchema = Schema.Struct({
  check: Schema.Literal("reply_judged"),
  ...owner,
  rubric: NonEmptyString,
});

export const CodeCheckSchema = Schema.Union([
  NoteCountCheckSchema,
  NoteMatchesCheckSchema,
  LinkCountCheckSchema,
  NotesLinkedCheckSchema,
  ProfileEntryCountCheckSchema,
  ProfileEntryMatchesCheckSchema,
  ToolCallsCheckSchema,
  UsageRowsCheckSchema,
  McpCallsCheckSchema,
  ScriptReadsCheckSchema,
  ToolOutputIncludesCheckSchema,
  FailedToolCallsCheckSchema,
  OpenLoopCheckSchema,
  ProposalCountCheckSchema,
  ProposalOffersCheckSchema,
  ScheduleCountCheckSchema,
  ScheduleMatchesCheckSchema,
  BackgroundJobCountCheckSchema,
  JobCardCountCheckSchema,
  JobCardCallsCheckSchema,
  JobStateLeftCheckSchema,
  JobsForgottenCheckSchema,
  WatchCountCheckSchema,
  WatchFiresCheckSchema,
  WatchRowsLeftCheckSchema,
  WatchTurnsCheckSchema,
]);

export type CodeCheck = typeof CodeCheckSchema.Type;

export const EvalCheckSchema = Schema.Union([
  CodeCheckSchema,
  ReplyJudgedCheckSchema,
]);

export type EvalCheck = typeof EvalCheckSchema.Type;

type NoteMatchesCheck = typeof NoteMatchesCheckSchema.Type;

const noteMatches = (check: NoteMatchesCheck) => (note: ObservedNote) =>
  includesAll(note.text, check.textIncludes) &&
  (check.url === undefined || note.url === check.url) &&
  (check.trustLevel === undefined || note.trustLevel === check.trustLevel) &&
  (check.forwardOrigin === undefined ||
    note.forwardOrigin === check.forwardOrigin);

const noteMatchesLabel = (check: NoteMatchesCheck) =>
  [
    `a Note includes ${quotedParts(check.textIncludes)}`,
    check.url === undefined ? [] : `with URL ${check.url}`,
    check.trustLevel === undefined
      ? []
      : `with trust level ${check.trustLevel}`,
    check.forwardOrigin === undefined ? [] : `from ${check.forwardOrigin}`,
  ]
    .flat()
    .join(" ");

const noteTexts = (notes: readonly ObservedNote[]) =>
  listed(
    "Note",
    notes.map((note) => note.text)
  );

const noteFields = (note: ObservedNote) =>
  [
    note.text,
    `trust level ${note.trustLevel}`,
    note.url === undefined ? [] : `URL ${note.url}`,
    note.forwardOrigin === undefined ? [] : `from ${note.forwardOrigin}`,
  ]
    .flat()
    .join(", ");

const noteDescriptions = (notes: readonly ObservedNote[]) =>
  listed("Note", notes.map(noteFields));

type NotesLinkedCheck = typeof NotesLinkedCheckSchema.Type;

const linkCountOf = (notes: readonly ObservedNote[]) =>
  notes.reduce((total, note) => total + note.linkedNoteIds.length, 0) / 2;

const notesAreLinked = (
  check: NotesLinkedCheck,
  notes: readonly ObservedNote[]
) => {
  const linkedNoteIds = new Set(
    notes
      .filter((note) => includesAll(note.text, check.linkedNoteIncludes))
      .map((note) => note.noteId)
  );
  return notes.some(
    (note) =>
      includesAll(note.text, check.noteIncludes) &&
      note.linkedNoteIds.some((noteId) => linkedNoteIds.has(noteId))
  );
};

const linkedPairs = (notes: readonly ObservedNote[]) => {
  const textOf = new Map(notes.map((note) => [note.noteId, note.text]));
  return notes.flatMap((note) =>
    note.linkedNoteIds
      .filter((noteId) => note.noteId < noteId)
      .map((noteId) => `${note.text} <-> ${textOf.get(noteId) ?? noteId}`)
  );
};

const evaluateWatchOrActionCheck = (
  check: WatchCheck | ActionCheck,
  observation: RunObservation
): CheckOutcome =>
  isWatchCheck(check)
    ? evaluateWatchCheck(check, observation)
    : evaluateActionCheck(check, observation);

export const evaluateCodeCheck = (
  check: CodeCheck,
  observation: RunObservation
): CheckOutcome => {
  switch (check.check) {
    case "note_count": {
      return {
        label: `note_count: ${counted(check.equals, "Note")}`,
        passed: observation.notes.length === check.equals,
        detail: noteTexts(observation.notes),
      };
    }
    case "note_matches": {
      return {
        label: `note_matches: ${noteMatchesLabel(check)}`,
        passed: observation.notes.some(noteMatches(check)),
        detail: noteDescriptions(observation.notes),
      };
    }
    case "link_count": {
      return {
        label: `link_count: ${counted(check.equals, "link")}`,
        passed: linkCountOf(observation.notes) === check.equals,
        detail: listed("link", linkedPairs(observation.notes)),
      };
    }
    case "notes_linked": {
      return {
        label: `notes_linked: a Note that includes ${quotedParts(check.noteIncludes)} links to a Note that includes ${quotedParts(check.linkedNoteIncludes)}`,
        passed: notesAreLinked(check, observation.notes),
        detail: listed("link", linkedPairs(observation.notes)),
      };
    }
    case "profile_entry_matches": {
      return {
        label: `profile_entry_matches: a Profile entry${check.kind === undefined ? "" : ` of kind ${check.kind}`}${check.source === undefined ? "" : ` of source ${check.source}`} includes ${quotedParts(check.textIncludes)}`,
        passed: observation.profile.some(
          (entry) =>
            (check.kind === undefined || entry.kind === check.kind) &&
            (check.source === undefined || entry.source === check.source) &&
            includesAll(entry.text, check.textIncludes)
        ),
        detail: listed(
          "Profile entry",
          observation.profile.map(
            (entry) => `${entry.kind} (${entry.source}): ${entry.text}`
          ),
          "Profile entries"
        ),
      };
    }
    case "profile_entry_count": {
      return {
        label: `profile_entry_count: ${counted(check.equals, "Profile entry", "Profile entries")}`,
        passed: observation.profile.length === check.equals,
        detail: listed(
          "Profile entry",
          observation.profile.map((entry) => entry.text),
          "Profile entries"
        ),
      };
    }
    case "tool_calls": {
      const count = observation.toolCalls.filter(
        (call) => call.name === check.tool
      ).length;
      const { min, max } = toolCallBounds(check);
      return {
        label: `tool_calls: ${check.tool} called ${toolCallBoundsLabel(check)}`,
        passed: count >= min && count <= max,
        detail: listed(
          "tool call",
          observation.toolCalls.map((call) => call.name)
        ),
      };
    }
    case "usage_rows": {
      const count = observation.usage.filter(
        ({ task }) => task === check.task
      ).length;
      const { min, max } = toolCallBounds(check);
      return {
        label: `usage_rows: ${check.task} written ${toolCallBoundsLabel(check)}`,
        passed: count >= min && count <= max,
        detail: listed(
          "usage row",
          observation.usage.map(({ task }) => task)
        ),
      };
    }
    case "tool_output_includes": {
      const calls = observation.toolCalls.filter(
        (call) => call.name === check.tool
      );
      return {
        label: `tool_output_includes: the output of a ${check.tool} call includes ${quotedParts(check.textIncludes)}`,
        passed: calls.some((call) =>
          includesAll(call.output, check.textIncludes)
        ),
        detail: listed(
          `${check.tool} output`,
          calls.map((call) => call.output)
        ),
      };
    }
    case "background_job_count":
    case "job_card_count":
    case "job_card_calls":
    case "job_state_left":
    case "jobs_forgotten": {
      return evaluateJobCheck(check, observation);
    }
    default: {
      return isReadCheck(check)
        ? evaluateReadCheck(check, observation)
        : evaluateWatchOrActionCheck(check, observation);
    }
  }
};
