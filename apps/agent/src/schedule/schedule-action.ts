import { Schema, SchemaTransformation } from "effect";

import { quietLookSlots } from "../quiet-look/quiet-look-values.ts";
import { PeriodSchema } from "../routine/routine-period.ts";

export const SendTextSchema = Schema.Struct({
  _tag: Schema.Literal("SendText"),
  text: Schema.String,
});

export const RunPromptSchema = Schema.Struct({
  _tag: Schema.Literal("RunPrompt"),
  prompt: Schema.String,
});

export const CheckInSchema = Schema.Struct({
  _tag: Schema.Literal("CheckIn"),
  routineId: Schema.String,
  period: Schema.optionalKey(PeriodSchema),
});

export const CoachSchema = Schema.Struct({
  _tag: Schema.Literal("Coach"),
});

export const NightReviewSchema = Schema.Struct({
  _tag: Schema.Literal("NightReview"),
});

export const QuietLookSchema = Schema.Struct({
  _tag: Schema.Literal("QuietLook"),
  slot: Schema.Literals(quietLookSlots),
});

export const PlannedJobSchema = Schema.Struct({
  _tag: Schema.Literal("PlannedJob"),
  plannedJobId: Schema.String,
});

export const FirstLookSchema = Schema.Struct({
  _tag: Schema.Literal("FirstLook"),
  catalogIds: Schema.Array(Schema.String),
});

export const RunStoredScriptSchema = Schema.Struct({
  _tag: Schema.Literal("RunStoredScript"),
  storedScriptId: Schema.String,
});

export const ScheduleActionSchema = Schema.Union([
  SendTextSchema,
  RunPromptSchema,
  CheckInSchema,
  CoachSchema,
  NightReviewSchema,
  RunStoredScriptSchema,
  QuietLookSchema,
  PlannedJobSchema,
  FirstLookSchema,
]);

export type SendText = typeof SendTextSchema.Type;
export type RunPrompt = typeof RunPromptSchema.Type;
export type CheckIn = typeof CheckInSchema.Type;
export type Coach = typeof CoachSchema.Type;
export type NightReviewAction = typeof NightReviewSchema.Type;
export type QuietLookAction = typeof QuietLookSchema.Type;
export type FirstLookAction = typeof FirstLookSchema.Type;
export type RunStoredScript = typeof RunStoredScriptSchema.Type;
export type ScheduleAction = typeof ScheduleActionSchema.Type;
export type ScheduleActionTag = ScheduleAction["_tag"];

const SendTextColumnsSchema = Schema.Struct({
  action: Schema.Literal("send_text"),
  text: Schema.String,
}).pipe(
  Schema.decodeTo(
    SendTextSchema,
    SchemaTransformation.transform({
      decode: ({ text }) => ({ _tag: "SendText" as const, text }),
      encode: ({ text }) => ({ action: "send_text" as const, text }),
    })
  )
);

const RunPromptColumnsSchema = Schema.Struct({
  action: Schema.Literal("run_prompt"),
  text: Schema.String,
}).pipe(
  Schema.decodeTo(
    RunPromptSchema,
    SchemaTransformation.transform({
      decode: ({ text }) => ({ _tag: "RunPrompt" as const, prompt: text }),
      encode: ({ prompt }) => ({ action: "run_prompt" as const, text: prompt }),
    })
  )
);

const snoozedPeriodSeparator = "/";

const checkInTextOf = ({ routineId, period }: CheckIn) =>
  period === undefined
    ? routineId
    : `${routineId}${snoozedPeriodSeparator}${period}`;

const checkInOfText = (text: string): CheckIn => {
  const [routineId = "", period] = text.split(snoozedPeriodSeparator);
  return period === undefined
    ? { _tag: "CheckIn", routineId }
    : { _tag: "CheckIn", routineId, period };
};

const CheckInColumnsSchema = Schema.Struct({
  action: Schema.Literal("check_in"),
  text: Schema.String,
}).pipe(
  Schema.decodeTo(
    CheckInSchema,
    SchemaTransformation.transform({
      decode: ({ text }) => checkInOfText(text),
      encode: (checkIn) => ({
        action: "check_in" as const,
        text: checkInTextOf(checkIn),
      }),
    })
  )
);

const CoachColumnsSchema = Schema.Struct({
  action: Schema.Literal("coach"),
  text: Schema.String,
}).pipe(
  Schema.decodeTo(
    CoachSchema,
    SchemaTransformation.transform({
      decode: () => ({ _tag: "Coach" as const }),
      encode: () => ({ action: "coach" as const, text: "" }),
    })
  )
);

const NightReviewColumnsSchema = Schema.Struct({
  action: Schema.Literal("night_review"),
  text: Schema.String,
}).pipe(
  Schema.decodeTo(
    NightReviewSchema,
    SchemaTransformation.transform({
      decode: () => ({ _tag: "NightReview" as const }),
      encode: () => ({ action: "night_review" as const, text: "" }),
    })
  )
);

const RunStoredScriptColumnsSchema = Schema.Struct({
  action: Schema.Literal("run_stored_script"),
  text: Schema.String,
}).pipe(
  Schema.decodeTo(
    RunStoredScriptSchema,
    SchemaTransformation.transform({
      decode: ({ text }) => ({
        _tag: "RunStoredScript" as const,
        storedScriptId: text,
      }),
      encode: ({ storedScriptId }) => ({
        action: "run_stored_script" as const,
        text: storedScriptId,
      }),
    })
  )
);

const QuietLookColumnsSchema = Schema.Struct({
  action: Schema.Literal("quiet_look"),
  text: Schema.Literals(quietLookSlots),
}).pipe(
  Schema.decodeTo(
    QuietLookSchema,
    SchemaTransformation.transform({
      decode: ({ text }) => ({ _tag: "QuietLook" as const, slot: text }),
      encode: ({ slot }) => ({ action: "quiet_look" as const, text: slot }),
    })
  )
);

const PlannedJobColumnsSchema = Schema.Struct({
  action: Schema.Literal("planned_job"),
  text: Schema.String,
}).pipe(
  Schema.decodeTo(
    PlannedJobSchema,
    SchemaTransformation.transform({
      decode: ({ text }) => ({
        _tag: "PlannedJob" as const,
        plannedJobId: text,
      }),
      encode: ({ plannedJobId }) => ({
        action: "planned_job" as const,
        text: plannedJobId,
      }),
    })
  )
);

const firstLookSeparator = ",";

const firstLookTextOf = ({ catalogIds }: FirstLookAction) =>
  catalogIds.join(firstLookSeparator);

const FirstLookColumnsSchema = Schema.Struct({
  action: Schema.Literal("first_look"),
  text: Schema.String,
}).pipe(
  Schema.decodeTo(
    FirstLookSchema,
    SchemaTransformation.transform({
      decode: ({ text }): FirstLookAction => ({
        _tag: "FirstLook",
        catalogIds: text.split(firstLookSeparator),
      }),
      encode: (firstLook) => ({
        action: "first_look" as const,
        text: firstLookTextOf(firstLook),
      }),
    })
  )
);

const ScheduleActionColumnsSchema = Schema.Union([
  SendTextColumnsSchema,
  RunPromptColumnsSchema,
  CheckInColumnsSchema,
  CoachColumnsSchema,
  NightReviewColumnsSchema,
  RunStoredScriptColumnsSchema,
  QuietLookColumnsSchema,
  PlannedJobColumnsSchema,
  FirstLookColumnsSchema,
]);

export const actionOfColumns = Schema.decodeUnknownSync(
  ScheduleActionColumnsSchema
);

export const columnsOfAction = Schema.encodeSync(ScheduleActionColumnsSchema);

const actionColumns = {
  SendText: "send_text",
  RunPrompt: "run_prompt",
  CheckIn: "check_in",
  Coach: "coach",
  NightReview: "night_review",
  RunStoredScript: "run_stored_script",
  QuietLook: "quiet_look",
  PlannedJob: "planned_job",
  FirstLook: "first_look",
} as const satisfies Record<ScheduleActionTag, string>;

export const actionColumnOfTag = (tag: ScheduleActionTag) => actionColumns[tag];

export const textOfAction = (action: ScheduleAction) => {
  switch (action._tag) {
    case "SendText": {
      return action.text;
    }
    case "RunPrompt": {
      return action.prompt;
    }
    case "CheckIn": {
      return checkInTextOf(action);
    }
    case "Coach":
    case "NightReview": {
      return "";
    }
    case "RunStoredScript": {
      return action.storedScriptId;
    }
    case "QuietLook": {
      return action.slot;
    }
    case "PlannedJob": {
      return action.plannedJobId;
    }
    case "FirstLook": {
      return firstLookTextOf(action);
    }
    default: {
      return action satisfies never;
    }
  }
};
