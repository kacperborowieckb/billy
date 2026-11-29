import { Schema } from "effect";

import type { McpInputResponse } from "./mcp-hub-contract.ts";
import {
  ServerQuestionFormSchema,
  ServerQuestionValueSchema,
} from "./mcp-server-form.ts";
import type { ServerQuestionValue } from "./mcp-server-form.ts";

export const maxServerQuestionRounds = 3;

export const ServerQuestionSchema = Schema.Struct({
  catalogId: Schema.String,
  tool: Schema.String,
  serviceName: Schema.String,
  form: ServerQuestionFormSchema,
  requestState: Schema.optionalKey(Schema.String),
  sentArguments: Schema.Record(Schema.String, Schema.Unknown),
  round: Schema.Int,
});

export type ServerQuestion = typeof ServerQuestionSchema.Type;

export const ServerAnswerSchema = Schema.Union([
  Schema.Struct({
    action: Schema.Literal("accept"),
    value: ServerQuestionValueSchema,
  }),
  Schema.Struct({ action: Schema.Literal("decline") }),
]);

export type ServerAnswer = typeof ServerAnswerSchema.Type;

export const encodeServerQuestion = Schema.encodeSync(
  Schema.fromJsonString(ServerQuestionSchema)
);

export const decodeServerQuestion = Schema.decodeUnknownOption(
  Schema.fromJsonString(ServerQuestionSchema)
);

export const encodeServerAnswer = Schema.encodeSync(
  Schema.fromJsonString(ServerAnswerSchema)
);

export const decodeServerAnswer = Schema.decodeUnknownOption(
  Schema.fromJsonString(ServerAnswerSchema)
);

export const declineValueCode = "decline";

const maxValueCodeCharacters = 64;

const cutMark = "...";

export const maxShownValueCodeLength = maxValueCodeCharacters + cutMark.length;

const shownValueCode = (value: ServerQuestionValue) => {
  const code = String(value);
  return code.length <= maxValueCodeCharacters
    ? code
    : `${code.slice(0, maxValueCodeCharacters)}${cutMark}`;
};

export const valueCodeOf = (answer: ServerAnswer) =>
  answer.action === "decline" ? declineValueCode : shownValueCode(answer.value);

export interface ServerQuestionPress {
  readonly answer: string;
  readonly choice?: number | undefined;
}

export const serverAnswerOf = (
  question: Pick<ServerQuestion, "form">,
  { answer, choice }: ServerQuestionPress
): ServerAnswer | undefined => {
  if (answer === "decline") {
    return { action: "decline" };
  }
  if (answer !== "choose" || choice === undefined) {
    return undefined;
  }
  const chosen = question.form.choices[choice];
  return chosen === undefined
    ? undefined
    : { action: "accept", value: chosen.value };
};

export const inputResponseOf = (
  question: Pick<ServerQuestion, "form">,
  answer: ServerAnswer
): McpInputResponse =>
  answer.action === "decline"
    ? { action: "decline" }
    : {
        action: "accept",
        content: { [question.form.field]: answer.value },
      };
