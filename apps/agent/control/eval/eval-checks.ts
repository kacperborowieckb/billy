import { Schema } from "effect";

import { NonEmptyString } from "../../eval/eval-contract.ts";
import type { ObservedNote } from "../../eval/eval-contract.ts";
import {
  trustLevels,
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
  evaluateFollowUpCheck,
  FollowUpHabitCountCheckSchema,
  FollowUpsSetCheckSchema,
  isFollowUpCheck,
} from "./eval-follow-up-checks.ts";
import type { FollowUpCheck } from "./eval-follow-up-checks.ts";
import {
  evaluateGoalCheck,
  GoalPlanMatchesCheckSchema,
  isGoalCheck,
  LastQuietLookCheckSchema,
  ReminderEndingCheckSchema,
} from "./eval-goal-checks.ts";
import type { GoalCheck } from "./eval-goal-checks.ts";
import {
  BackgroundJobCountCheckSchema,
  evaluateJobCheck,
  JobCardCallsCheckSchema,
  JobCardCountCheckSchema,
  JobsForgottenCheckSchema,
  JobStateLeftCheckSchema,
} from "./eval-job-checks.ts";
import {
  evaluateOutcomeLabelCheck,
  OutcomeLabelCheckSchema,
} from "./eval-outcome-label-check.ts";
import type { OutcomeLabelCheck } from "./eval-outcome-label-check.ts";
import {
  evaluatePageCheck,
  isPageCheck,
  PageCopyCountCheckSchema,
  PageCountCheckSchema,
  PageShowsCheckSchema,
  PageTableRowsCheckSchema,
  PagesLeaveOutCheckSchema,
} from "./eval-page-checks.ts";
import {
  evaluateProfileCheck,
  ProfileEntryCountCheckSchema,
  ProfileEntryMatchesCheckSchema,
  ProfileQuestionCheckSchema,
} from "./eval-profile-checks.ts";
import {
  evaluateReadCheck,
  isReadCheck,
  McpCallsCheckSchema,
  ScriptReadsCheckSchema,
} from "./eval-read-checks.ts";
import {
  evaluateSetupCheck,
  isSetupCheck,
  OwnerSetupCheckSchema,
  SentAfterConnectCheckSchema,
} from "./eval-setup-checks.ts";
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

const ToolCallsCheckSchema = Schema.Struct({
  check: Schema.Literal("tool_calls"),
  ...owner,
  tool: NonEmptyString,
  inputIncludes: Schema.optionalKey(TextIncludesSchema),
  done: Schema.optionalKey(Schema.Literal(true)),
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
  ProfileQuestionCheckSchema,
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
  OutcomeLabelCheckSchema,
  FollowUpHabitCountCheckSchema,
  FollowUpsSetCheckSchema,
  GoalPlanMatchesCheckSchema,
  LastQuietLookCheckSchema,
  ReminderEndingCheckSchema,
  PageCountCheckSchema,
  PageShowsCheckSchema,
  PageTableRowsCheckSchema,
  PagesLeaveOutCheckSchema,
  PageCopyCountCheckSchema,
  OwnerSetupCheckSchema,
  SentAfterConnectCheckSchema,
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

const evaluateOtherCheck = (
  check:
    | WatchCheck
    | ActionCheck
    | OutcomeLabelCheck
    | FollowUpCheck
    | GoalCheck,
  observation: RunObservation
): CheckOutcome => {
  if (check.check === "outcome_label") {
    return evaluateOutcomeLabelCheck(check, observation);
  }
  if (isGoalCheck(check)) {
    return evaluateGoalCheck(check, observation);
  }
  if (isFollowUpCheck(check)) {
    return evaluateFollowUpCheck(check, observation);
  }
  return isWatchCheck(check)
    ? evaluateWatchCheck(check, observation)
    : evaluateActionCheck(check, observation);
};

const evaluateToolCalls = (
  check: typeof ToolCallsCheckSchema.Type,
  observation: RunObservation
): CheckOutcome => {
  const { tool, inputIncludes = [], done = false } = check;
  const count = observation.toolCalls.filter(
    ({ name, input, failed }) =>
      name === tool && includesAll(input, inputIncludes) && !(done && failed)
  ).length;
  const { min, max } = toolCallBounds(check);
  return {
    label: `tool_calls: ${tool}${inputIncludes.length === 0 ? "" : ` with ${quotedParts(inputIncludes)}`} ${done ? "done" : "called"} ${toolCallBoundsLabel(check)}`,
    passed: count >= min && count <= max,
    detail: listed(
      "tool call",
      observation.toolCalls.map(({ name, failed }) =>
        done && failed ? `${name} (failed)` : name
      )
    ),
  };
};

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
    case "profile_entry_matches":
    case "profile_entry_count":
    case "profile_question": {
      return evaluateProfileCheck(check, observation);
    }
    case "tool_calls": {
      return evaluateToolCalls(check, observation);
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
      if (isSetupCheck(check)) {
        return evaluateSetupCheck(check, observation);
      }
      if (isPageCheck(check)) {
        return evaluatePageCheck(check, observation);
      }
      return isReadCheck(check)
        ? evaluateReadCheck(check, observation)
        : evaluateOtherCheck(check, observation);
    }
  }
};
