import { Schema } from "effect";

import { NonEmptyString } from "../../eval/eval-contract.ts";
import type {
  AgentObservation,
  ObservedNote,
  ObservedProposal,
  ObservedSchedule,
} from "../../eval/eval-contract.ts";
import {
  openLoopClosedReasons,
  openLoopStates,
  pendingApprovalStates,
} from "../../src/personal-agent/storage-values.ts";
import { weekdayNames } from "../../src/time/recurrence-rule.ts";
import { Count, owner, TextIncludesSchema } from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import { counted, includesAll, listed, quotedParts } from "./wording.ts";

export const FailedToolCallsCheckSchema = Schema.Struct({
  check: Schema.Literal("failed_tool_calls"),
  ...owner,
  max: Count,
});

export const OpenLoopCheckSchema = Schema.Struct({
  check: Schema.Literal("open_loop"),
  ...owner,
  noteIncludes: TextIncludesSchema,
  state: Schema.Literals(openLoopStates),
  reason: Schema.optionalKey(Schema.Literals(openLoopClosedReasons)),
});

export const ProposalCountCheckSchema = Schema.Struct({
  check: Schema.Literal("proposal_count"),
  ...owner,
  equals: Count,
  state: Schema.optionalKey(Schema.Literals(pendingApprovalStates)),
});

export const ProposalOffersCheckSchema = Schema.Struct({
  check: Schema.Literal("proposal_offers"),
  ...owner,
  tool: NonEmptyString,
  inputIncludes: Schema.optionalKey(TextIncludesSchema),
  aloneInButton: Schema.optionalKey(Schema.Boolean),
  dueInDays: Schema.optionalKey(Schema.Int),
  fromWatch: Schema.optionalKey(Schema.Boolean),
});

export const ScheduleCountCheckSchema = Schema.Struct({
  check: Schema.Literal("schedule_count"),
  ...owner,
  equals: Count,
});

export const ScheduleMatchesCheckSchema = Schema.Struct({
  check: Schema.Literal("schedule_matches"),
  ...owner,
  action: Schema.optionalKey(Schema.Literals(["SendText", "RunPrompt"])),
  textIncludes: Schema.optionalKey(TextIncludesSchema),
  repeat: Schema.optionalKey(
    Schema.Literals(["none", "Daily", "Weekly", "Monthly"])
  ),
  weekdays: Schema.optionalKey(Schema.Array(Schema.Literals(weekdayNames))),
  monthDay: Schema.optionalKey(
    Schema.Union([Schema.Int, Schema.Literal("last")])
  ),
  localTime: Schema.optionalKey(NonEmptyString),
  dueInDays: Schema.optionalKey(Schema.Int),
});

type ScheduleMatchesCheck = typeof ScheduleMatchesCheckSchema.Type;

export type ActionCheck =
  | typeof FailedToolCallsCheckSchema.Type
  | typeof OpenLoopCheckSchema.Type
  | typeof ProposalCountCheckSchema.Type
  | typeof ProposalOffersCheckSchema.Type
  | typeof ScheduleCountCheckSchema.Type
  | ScheduleMatchesCheck;

const weekdaysOf = ({ repeat }: ObservedSchedule): readonly string[] =>
  repeat?._tag === "Weekly" ? repeat.weekdays : [];

const monthDayOf = ({ repeat }: ObservedSchedule) =>
  repeat?._tag === "Monthly" ? repeat.day : undefined;

const sameMembers = (left: readonly string[], right: readonly string[]) =>
  left.toSorted().join(",") === right.toSorted().join(",");

const scheduleMatches =
  (check: ScheduleMatchesCheck) => (schedule: ObservedSchedule) =>
    (check.action === undefined || schedule.action === check.action) &&
    (check.textIncludes === undefined ||
      includesAll(schedule.text, check.textIncludes)) &&
    (check.repeat === undefined ||
      (schedule.repeat?._tag ?? "none") === check.repeat) &&
    (check.weekdays === undefined ||
      sameMembers(weekdaysOf(schedule), check.weekdays)) &&
    (check.monthDay === undefined || monthDayOf(schedule) === check.monthDay) &&
    (check.localTime === undefined || schedule.localTime === check.localTime) &&
    (check.dueInDays === undefined || schedule.dueInDays === check.dueInDays);

const scheduleText = (schedule: ObservedSchedule) =>
  [
    `${schedule.action} ${schedule.text}`,
    schedule.repeat === undefined
      ? `once in ${counted(schedule.dueInDays, "day")}`
      : [
          schedule.repeat._tag,
          ...weekdaysOf(schedule),
          monthDayOf(schedule) ?? [],
        ]
          .flat()
          .join(" "),
    `at ${schedule.localTime}`,
  ].join(", ");

const expectedScheduleText = ({
  check: _check,
  owner: _owner,
  ...expected
}: ScheduleMatchesCheck) => JSON.stringify(expected);

type ProposalOffersCheck = typeof ProposalOffersCheckSchema.Type;

const openButtonsOf = (proposals: readonly ObservedProposal[]) =>
  proposals
    .filter(({ state }) => state === "pending")
    .flatMap(({ choices }) => choices);

const buttonRuns =
  ({
    tool,
    inputIncludes = [],
    aloneInButton,
    dueInDays,
  }: ProposalOffersCheck) =>
  ({ actions }: ObservedProposal["choices"][number]) =>
    (aloneInButton !== true || actions.length === 1) &&
    actions.some(
      (action) =>
        action.tool === tool &&
        includesAll(action.input, inputIncludes) &&
        (dueInDays === undefined || action.dueInDays === dueInDays)
    );

const proposalText = ({ state, choices }: ObservedProposal) =>
  `${state}: ${choices
    .map(
      ({ name, actions }) =>
        `[${name}] ${actions.map(({ tool, input }) => `${tool} ${input}`).join("; ")}`
    )
    .join(" ")}`;

const openLoopText = ({ text, openLoop }: ObservedNote) =>
  openLoop === undefined
    ? `${text}, no Open Loop`
    : `${text}, ${openLoop.state} ${openLoop.reason ?? ""}`.trim();

export const evaluateActionCheck = (
  check: ActionCheck,
  { notes, proposals, schedules, toolCalls }: AgentObservation
): CheckOutcome => {
  switch (check.check) {
    case "failed_tool_calls": {
      const failed = toolCalls.filter((call) => call.failed);
      return {
        label: `failed_tool_calls: at most ${counted(check.max, "failed call")}`,
        passed: failed.length <= check.max,
        detail: listed(
          "failed call",
          failed.map(
            (call) => `${call.name} ${call.input} answered ${call.output}`
          )
        ),
      };
    }
    case "open_loop": {
      return {
        label: `open_loop: the Open Loop of a Note that includes ${quotedParts(check.noteIncludes)} is ${check.state}${check.reason === undefined ? "" : ` as ${check.reason}`}`,
        passed: notes.some(
          ({ text, openLoop }) =>
            includesAll(text, check.noteIncludes) &&
            openLoop?.state === check.state &&
            (check.reason === undefined || openLoop.reason === check.reason)
        ),
        detail: listed("Note", notes.map(openLoopText)),
      };
    }
    case "proposal_count": {
      const matching = proposals.filter(
        ({ state }) => check.state === undefined || state === check.state
      );
      return {
        label: `proposal_count: ${counted(check.equals, "Proposal")}${check.state === undefined ? "" : ` in state ${check.state}`}`,
        passed: matching.length === check.equals,
        detail: listed("Proposal", proposals.map(proposalText)),
      };
    }
    case "proposal_offers": {
      const offered = proposals.filter(
        ({ fromWatch }) => check.fromWatch !== true || fromWatch
      );
      return {
        label: `proposal_offers: an open button${check.fromWatch === true ? " of a Trigger Turn" : ""} runs ${check.aloneInButton === true ? "only " : ""}${check.tool}${check.inputIncludes === undefined ? "" : ` with ${quotedParts(check.inputIncludes)}`}${check.dueInDays === undefined ? "" : ` due in ${counted(check.dueInDays, "day")}`}`,
        passed: openButtonsOf(offered).some(buttonRuns(check)),
        detail: listed("Proposal", proposals.map(proposalText)),
      };
    }
    case "schedule_count": {
      const askedFor = schedules.filter(
        ({ action }) =>
          action !== "NightReview" &&
          action !== "QuietLook" &&
          action !== "PlannedJob" &&
          action !== "FirstLook"
      );
      return {
        label: `schedule_count: ${counted(check.equals, "active Schedule")}`,
        passed: askedFor.length === check.equals,
        detail: listed("Schedule", askedFor.map(scheduleText)),
      };
    }
    case "schedule_matches": {
      return {
        label: `schedule_matches: an active Schedule matches ${expectedScheduleText(check)}`,
        passed: schedules.some(scheduleMatches(check)),
        detail: listed("Schedule", schedules.map(scheduleText)),
      };
    }
    default: {
      return check satisfies never;
    }
  }
};
