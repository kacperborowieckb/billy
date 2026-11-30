import { jsonSchema } from "ai";
import type { JSONSchema7 } from "ai";
import { Result, Schema } from "effect";

import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import { maxChoiceNameCharacters } from "./proposal.ts";

export const ProposalRequestSchema = Schema.Struct({
  choices: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      actions: Schema.Array(
        Schema.Struct({ tool: Schema.String, input: Schema.Unknown })
      ),
    })
  ),
});

export type ProposalRequest = typeof ProposalRequestSchema.Type;

const actionVariantOf = async ([toolName, tool]: [
  string,
  AgentTool,
]): Promise<JSONSchema7> => ({
  type: "object",
  properties: {
    tool: { type: "string", enum: [toolName] },
    input: await tool.inputJsonSchema(),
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
      description: "The buttons of the Proposal. Give exactly one Choice.",
      items: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: `The name of the button, at most ${maxChoiceNameCharacters} characters, that says what a tap does.`,
          },
          actions: {
            type: "array",
            description:
              "The tool calls that a tap on this button runs. Give exactly one.",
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
