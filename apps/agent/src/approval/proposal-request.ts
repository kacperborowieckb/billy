import { jsonSchema } from "ai";
import type { JSONSchema7 } from "ai";
import { Result, Schema } from "effect";

import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import {
  maxActionsPerChoice,
  maxChoiceNameCharacters,
  maxChoicesPerProposal,
} from "./proposal.ts";

const RequestedActionsSchema = Schema.Array(
  Schema.Struct({ tool: Schema.String, input: Schema.Unknown })
);

const RequestedChoiceSchema = Schema.Struct({
  name: Schema.String,
  actions: RequestedActionsSchema,
});

export const ProposalRequestSchema = Schema.Struct({
  choices: Schema.Array(RequestedChoiceSchema),
});

export type ProposalRequest = typeof ProposalRequestSchema.Type;

export type RequestedAction = (typeof RequestedActionsSchema.Type)[number];

export type RequestedChoice = typeof RequestedChoiceSchema.Type;

export const SizedProposalRequestSchema = Schema.Struct({
  choices: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      actions: RequestedActionsSchema.check(
        Schema.isMaxLength(maxActionsPerChoice)
      ),
    })
  ).check(Schema.isMinLength(1), Schema.isMaxLength(maxChoicesPerProposal)),
});

const hasNoAction = ({ actions }: RequestedChoice) => actions.length === 0;

export const ChoicesWithAnActionSchema = Schema.Array(
  RequestedChoiceSchema
).check(Schema.makeFilter((choices) => !choices.every(hasNoAction)));

export const ChoicesWithOneNoAnswerAtMostSchema = Schema.Array(
  RequestedChoiceSchema
).check(
  Schema.makeFilter((choices) => choices.filter(hasNoAction).length <= 1)
);

const arraySizeKeywords: ReadonlySet<string> = new Set([
  "maxItems",
  "minItems",
  "prefixItems",
]);

const withoutArraySizes = (schema: JSONSchema7): JSONSchema7 =>
  JSON.parse(JSON.stringify(schema), (key, value: unknown) =>
    arraySizeKeywords.has(key) &&
    (typeof value === "number" || Array.isArray(value))
      ? undefined
      : value
  );

const actionVariantOf = async ([toolName, tool]: [
  string,
  AgentTool,
]): Promise<JSONSchema7> => ({
  type: "object",
  properties: {
    tool: { type: "string", enum: [toolName] },
    input: withoutArraySizes(await tool.inputJsonSchema()),
  },
  required: ["tool", "input"],
  additionalProperties: false,
});

const proposalJsonSchemaOf = async (
  actionTools: AgentTools
): Promise<JSONSchema7> => ({
  type: "object",
  properties: {
    choices: {
      type: "array",
      description: `The buttons of the Proposal. Give 1 to ${maxChoicesPerProposal} Choices.`,
      items: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: `The name of the button, at most ${maxChoiceNameCharacters} characters, that says what a tap does. Each button has its own name.`,
          },
          actions: {
            type: "array",
            description: `The tool calls that one tap on this button runs, in this order, at most ${maxActionsPerChoice}. Give none only for the one Choice that answers no.`,
            items: {
              anyOf: await Promise.all(
                Object.entries(actionTools).map(actionVariantOf)
              ),
            },
          },
        },
        required: ["name", "actions"],
        additionalProperties: false,
      },
    },
  },
  required: ["choices"],
  additionalProperties: false,
});

export const proposalInputSchemaOf = (actionTools: AgentTools) =>
  jsonSchema<ProposalRequest>(() => proposalJsonSchemaOf(actionTools), {
    validate: (value) =>
      Result.match(Schema.decodeUnknownResult(ProposalRequestSchema)(value), {
        onSuccess: (decoded) => ({ success: true, value: decoded }),
        onFailure: (issue) => ({
          success: false,
          error: new Error(String(issue)),
        }),
      }),
  });
