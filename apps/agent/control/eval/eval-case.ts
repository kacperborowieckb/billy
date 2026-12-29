import { Schema } from "effect";

import {
  FirstChatStartSchema,
  BriefRunSchema,
  ConnectedServiceSchema,
  FollowUpHabitSchema,
  NightReviewRunSchema,
  NonEmptyString,
  PromptRunSchema,
  QuietLookRunSchema,
  ReminderRunSchema,
  SeedCalendarEventSchema,
  SeedChatSchema,
  SeedGmailThreadsSchema,
  SeedGoalSchema,
  SeedPageSchema,
  SeedNoteSchema,
  SeedProfileEntrySchema,
  SeedFileSchema,
  SeedLabelledFollowUpSchema,
  SeedNotionPageSchema,
  SeedProactiveMessageSchema,
  SeedScheduleSchema,
  SeedTrackerSchema,
} from "../../eval/eval-contract.ts";
import { DetailLevelSchema } from "../../src/preferences/detail-level.ts";
import { IdentityPresetSchema } from "../../src/preferences/identity-preset.ts";
import { EvalCheckSchema } from "./eval-checks.ts";
import { OwnerLabelSchema, ownerLabelOf } from "./owner-label.ts";

export const OwnerEventSchema = Schema.Struct({
  text: NonEmptyString,
  forwardedFrom: Schema.optionalKey(NonEmptyString),
  waitForJobs: Schema.optionalKey(Schema.Boolean),
  owner: Schema.optionalKey(OwnerLabelSchema),
});

export type OwnerEvent = typeof OwnerEventSchema.Type;

const runOwner = { owner: Schema.optionalKey(OwnerLabelSchema) };

export const BackgroundRunEventSchema = Schema.Union([
  Schema.Struct({ ...PromptRunSchema.fields, ...runOwner }),
  Schema.Struct({ ...NightReviewRunSchema.fields, ...runOwner }),
  Schema.Struct({ ...QuietLookRunSchema.fields, ...runOwner }),
  Schema.Struct({ ...BriefRunSchema.fields, ...runOwner }),
  Schema.Struct({ ...ReminderRunSchema.fields, ...runOwner }),
]);

export type BackgroundRunEvent = typeof BackgroundRunEventSchema.Type;

export const ForgetJobsEventSchema = Schema.Struct({
  forget: Schema.Literal("background_jobs"),
  owner: Schema.optionalKey(OwnerLabelSchema),
});

export type ForgetJobsEvent = typeof ForgetJobsEventSchema.Type;

export const TapCardEventSchema = Schema.Struct({
  tap: Schema.Literal("newest_card"),
  owner: Schema.optionalKey(OwnerLabelSchema),
});

export type TapCardEvent = typeof TapCardEventSchema.Type;

export const PdfArrivesEventSchema = Schema.Struct({
  pdf: Schema.Struct({
    name: NonEmptyString,
    pages: Schema.Array(NonEmptyString).pipe(
      Schema.check(Schema.isMinLength(1))
    ),
  }),
  owner: Schema.optionalKey(OwnerLabelSchema),
});

export type PdfArrivesEvent = typeof PdfArrivesEventSchema.Type;

export const ConnectEventSchema = Schema.Struct({
  connect: ConnectedServiceSchema,
  owner: Schema.optionalKey(OwnerLabelSchema),
});

export type ConnectEvent = typeof ConnectEventSchema.Type;

export const StartEventSchema = Schema.Struct({
  start: FirstChatStartSchema,
  owner: Schema.optionalKey(OwnerLabelSchema),
});

export type StartEvent = typeof StartEventSchema.Type;

export const CaseEventSchema = Schema.Union([
  BackgroundRunEventSchema,
  OwnerEventSchema,
  ForgetJobsEventSchema,
  TapCardEventSchema,
  PdfArrivesEventSchema,
  ConnectEventSchema,
  StartEventSchema,
]);

export type CaseEvent = typeof CaseEventSchema.Type;

const opensChat = (event: CaseEvent) =>
  "text" in event || "start" in event || "pdf" in event;

const everyConnectHasAChat = (events: readonly CaseEvent[]) =>
  events.every(
    (event, index) =>
      !("connect" in event) ||
      events
        .slice(0, index)
        .some(
          (earlier) =>
            opensChat(earlier) && ownerLabelOf(earlier) === ownerLabelOf(event)
        )
  );

const newOwnerConnectsInAChat = Schema.makeFilter(
  ({
    newOwner,
    events,
  }: {
    readonly newOwner?: boolean;
    readonly events: readonly CaseEvent[];
  }) => newOwner !== true || everyConnectHasAChat(events),
  {
    expected:
      "a new Owner with a text, start, or pdf event before each connect event, because Telegram has no chat before the Owner writes and Billy can send nothing",
  }
);

const setupSeeds = ["timeZone", "identityPreset"] as const;

const newOwnerHasNoSetup = Schema.makeFilter(
  ({
    newOwner,
    seed,
  }: {
    readonly newOwner?: boolean;
    readonly seed?: Partial<Record<(typeof setupSeeds)[number], unknown>>;
  }) =>
    newOwner !== true ||
    setupSeeds.every((field) => seed?.[field] === undefined),
  { expected: `a new Owner with no seeded ${setupSeeds.join(", ")}` }
);

export const EvalCaseSchema = Schema.Struct({
  description: NonEmptyString,
  newOwner: Schema.optionalKey(Schema.Boolean),
  seed: Schema.optionalKey(
    Schema.Struct({
      timeZone: Schema.optionalKey(NonEmptyString),
      identityPreset: Schema.optionalKey(IdentityPresetSchema),
      detailLevel: Schema.optionalKey(DetailLevelSchema),
      quietHoursAwayFromNow: Schema.optionalKey(Schema.Boolean),
      notes: Schema.optionalKey(Schema.Array(SeedNoteSchema)),
      profile: Schema.optionalKey(Schema.Array(SeedProfileEntrySchema)),
      schedules: Schema.optionalKey(Schema.Array(SeedScheduleSchema)),
      trackers: Schema.optionalKey(Schema.Array(SeedTrackerSchema)),
      files: Schema.optionalKey(Schema.Array(SeedFileSchema)),
      proactiveMessages: Schema.optionalKey(
        Schema.Array(SeedProactiveMessageSchema)
      ),
      labelledFollowUps: Schema.optionalKey(
        Schema.Array(SeedLabelledFollowUpSchema)
      ),
      followUpHabits: Schema.optionalKey(Schema.Array(FollowUpHabitSchema)),
      goals: Schema.optionalKey(Schema.Array(SeedGoalSchema)),
      pages: Schema.optionalKey(Schema.Array(SeedPageSchema)),
      chat: Schema.optionalKey(SeedChatSchema),
      gmailThreads: Schema.optionalKey(SeedGmailThreadsSchema),
      calendarEvents: Schema.optionalKey(
        Schema.Array(SeedCalendarEventSchema).pipe(
          Schema.check(Schema.isMinLength(1))
        )
      ),
      notionPages: Schema.optionalKey(
        Schema.Array(SeedNotionPageSchema).pipe(
          Schema.check(Schema.isMinLength(1))
        )
      ),
    })
  ),
  events: Schema.Array(CaseEventSchema).pipe(
    Schema.check(Schema.isMinLength(1))
  ),
  checks: Schema.Array(EvalCheckSchema).pipe(
    Schema.check(Schema.isMinLength(1))
  ),
}).pipe(Schema.check(newOwnerHasNoSetup, newOwnerConnectsInAChat));

export type EvalCaseFile = typeof EvalCaseSchema.Encoded;

export interface EvalCase extends Readonly<typeof EvalCaseSchema.Type> {
  readonly name: string;
}
