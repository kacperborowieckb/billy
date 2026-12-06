import { Schema, SchemaTransformation } from "effect";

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
});

export const ScheduleActionSchema = Schema.Union([
  SendTextSchema,
  RunPromptSchema,
  CheckInSchema,
]);

export type SendText = typeof SendTextSchema.Type;
export type RunPrompt = typeof RunPromptSchema.Type;
export type CheckIn = typeof CheckInSchema.Type;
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

const CheckInColumnsSchema = Schema.Struct({
  action: Schema.Literal("check_in"),
  text: Schema.String,
}).pipe(
  Schema.decodeTo(
    CheckInSchema,
    SchemaTransformation.transform({
      decode: ({ text }) => ({ _tag: "CheckIn" as const, routineId: text }),
      encode: ({ routineId }) => ({
        action: "check_in" as const,
        text: routineId,
      }),
    })
  )
);

const ScheduleActionColumnsSchema = Schema.Union([
  SendTextColumnsSchema,
  RunPromptColumnsSchema,
  CheckInColumnsSchema,
]);

export const actionOfColumns = Schema.decodeUnknownSync(
  ScheduleActionColumnsSchema
);

export const columnsOfAction = Schema.encodeSync(ScheduleActionColumnsSchema);

const actionColumns = {
  SendText: "send_text",
  RunPrompt: "run_prompt",
  CheckIn: "check_in",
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
      return action.routineId;
    }
    default: {
      return action satisfies never;
    }
  }
};
