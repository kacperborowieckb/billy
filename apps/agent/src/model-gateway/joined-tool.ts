import type { JSONSchema7 } from "ai";
import { Effect, Predicate, Schema } from "effect";

import { callClasses } from "../approval/call-class.ts";
import { changeReportOf } from "../receipt/tool-change.ts";
import { agentTool, effectInputSchema, ToolFailed } from "./agent-tool.ts";
import type { AgentTool, JoinedOperations } from "./agent-tool.ts";
import { requestedOpOf } from "./requested-op.ts";
import { operationOfInput } from "./tool-of-call.ts";

export const absentOperationMessage = ({
  name,
  operations,
}: Pick<JoinedOperations, "name" | "operations">) =>
  `${name} does not have this op here. Nothing was changed. Give op as one of: ${Object.keys(operations).join(", ")}.`;

export const foreignFieldsMessage = (
  call: { readonly name: string; readonly op: string },
  foreign: readonly string[],
  own: readonly string[]
) =>
  `${call.name} with op ${call.op} does not take ${foreign.join(", ")}. Nothing was changed. ${own.length === 0 ? "It takes no other field." : `It takes only: ${own.join(", ")}.`}`;

const absentOperation = agentTool({
  description: "",
  inputSchema: effectInputSchema(Schema.Struct({ op: Schema.Never })),
  callClass: "Blocked",
  decidingValues: () => Effect.succeed([]),
  approvalSummary: {
    isInput: (_value): _value is never => false,
    of: () => Effect.succeed(""),
  },
  execute: () => Effect.succeed({}),
});

type FieldDefinition = NonNullable<JSONSchema7["properties"]>[string];

const fieldsOf = async (operation: AgentTool) => {
  const { properties = {} } = await operation.inputJsonSchema();
  const { op: _op, ...fields } = properties;
  return fields;
};

const inputRefusalOf = async (
  joined: JoinedOperations,
  input: unknown
): Promise<string | undefined> => {
  const operation = operationOfInput(joined, input);
  const op = requestedOpOf(input);
  if (operation === undefined || op === undefined) {
    return absentOperationMessage(joined);
  }
  const own = Object.keys(await fieldsOf(operation));
  const foreign = Object.keys(Predicate.isObject(input) ? input : {}).filter(
    (field) => field !== "op" && !own.includes(field)
  );
  return foreign.length === 0
    ? undefined
    : foreignFieldsMessage({ name: joined.name, op }, foreign, own);
};

const oneSchemaOf = (
  definitions: readonly FieldDefinition[]
): FieldDefinition => {
  const different = [
    ...new Map(
      definitions.map((definition) => [JSON.stringify(definition), definition])
    ).values(),
  ];
  const [only, ...others] = different;
  return only !== undefined && others.length === 0
    ? only
    : { anyOf: [...different] };
};

const flatInputSchemaOf = async (
  operations: JoinedOperations["operations"]
): Promise<JSONSchema7> => {
  const definitionsOf = new Map<string, FieldDefinition[]>();
  for (const fields of await Promise.all(
    Object.values(operations).map(fieldsOf)
  )) {
    for (const [name, definition] of Object.entries(fields)) {
      definitionsOf.set(name, [...(definitionsOf.get(name) ?? []), definition]);
    }
  }
  return {
    type: "object",
    properties: {
      op: { type: "string", enum: Object.keys(operations) },
      ...Object.fromEntries(
        [...definitionsOf].map(([name, definitions]) => [
          name,
          oneSchemaOf(definitions),
        ])
      ),
    },
    required: ["op"],
    additionalProperties: false,
  };
};

const descriptionOf = ({ about, operations }: JoinedOperations) =>
  [
    about,
    ...Object.entries(operations).map(
      ([op, { description }]) => `- ${op} ${description}`
    ),
  ].join("\n");

const hintOf = (operations: readonly AgentTool[]) =>
  operations.flatMap(({ ability }) => ability?.hint ?? []).join(" ");

export const joinedTool = (joined: JoinedOperations): AgentTool => {
  const operations = Object.values(joined.operations);
  const operationOf = (input: unknown) =>
    operationOfInput(joined, input) ?? absentOperation;
  return {
    joined,
    description: descriptionOf(joined),
    ability: { ...joined.ability, hint: hintOf(operations) },
    inputJsonSchema: () => flatInputSchemaOf(joined.operations),
    validateInput: async (input) => {
      const refusal = await inputRefusalOf(joined, input);
      return refusal === undefined
        ? operationOf(input).validateInput(input)
        : { success: false, error: new Error(refusal) };
    },
    decodedInputOf: (input) =>
      Effect.promise(() => inputRefusalOf(joined, input)).pipe(
        Effect.flatMap((refusal) =>
          refusal === undefined
            ? operationOf(input).decodedInputOf(input)
            : Effect.fail(new ToolFailed({ message: refusal }))
        )
      ),
    callClass:
      callClasses.find((callClass) =>
        operations.some((operation) => operation.callClass === callClass)
      ) ?? absentOperation.callClass,
    callClassOf: (input) => operationOf(input).callClassOf(input),
    callClassDependsOnInput:
      new Set(operations.map(({ callClass }) => callClass)).size > 1 ||
      operations.some(({ callClassDependsOnInput }) => callClassDependsOnInput),
    readsForEveryInput: operations.every(
      ({ readsForEveryInput }) => readsForEveryInput
    ),
    ownerTapOf: (input) => operationOf(input).ownerTapOf(input),
    ownerValuesNeededOf: (input, run) =>
      operationOf(input).ownerValuesNeededOf(input, run),
    decidingValuesOf: (input) =>
      operationOf(input).decidingValuesOf?.(input) ?? Effect.succeed([]),
    outsideDestinationsOf: (input) =>
      operationOf(input).outsideDestinationsOf(input),
    sendsOnlyBoundedValues: (input) =>
      operationOf(input).sendsOnlyBoundedValues(input),
    isPrivateAddition: (input) => operationOf(input).isPrivateAddition(input),
    changesSeveralRecords: (input) =>
      operationOf(input).changesSeveralRecords(input),
    readUrlOf: (input) => operationOf(input).readUrlOf(input),
    browseRequestOf: (input) => operationOf(input).browseRequestOf?.(input),
    storesStandingInstruction: (input) =>
      operationOf(input).storesStandingInstruction(input),
    followUpOf: (input) => operationOf(input).followUpOf(input),
    ...changeReportOf({
      changeOf: (input) => operationOf(input).changeOf(input),
      isHousekeeping: (input) => operationOf(input).isHousekeeping(input),
      fixTargetOf: (input) => operationOf(input).fixTargetOf(input),
      recordsOf: (input) => operationOf(input).recordsOf(input),
      recordNamesOf: (input) => operationOf(input).recordNamesOf(input),
    }),
    targetLabelOf: (input) =>
      operationOf(input).targetLabelOf?.(input) ?? Effect.succeed(undefined),
    ownerSummaryOf: (input, access) =>
      operationOf(input).ownerSummaryOf(input, access),
    shortLineOf: (input) => operationOf(input).shortLineOf(input),
    codeCardOf: (input, access) => operationOf(input).codeCardOf(input, access),
    codeOfferOf: (input, access) =>
      operationOf(input).codeOfferOf(input, access),
    isUndoable: (input) => operationOf(input).isUndoable(input),
    grantOf: (input) => operationOf(input).grantOf(input),
    approvalSummaryOf: (input) => operationOf(input).approvalSummaryOf(input),
    actionSummaryOf: (input) => operationOf(input).actionSummaryOf(input),
    hasExternalEffectOf: (input) =>
      operationOf(input).hasExternalEffectOf(input),
    storedInputOf: (input) => operationOf(input).storedInputOf(input),
    expectedFingerprintOf: (input) =>
      operationOf(input).expectedFingerprintOf(input),
    targetFingerprintOf: (input) =>
      operationOf(input).targetFingerprintOf(input),
    ...(operations.some(({ chosenInputOf }) => chosenInputOf !== undefined)
      ? {
          chosenInputOf: (input: unknown) =>
            operationOf(input).chosenInputOf?.(input) ?? Effect.succeed(input),
        }
      : {}),
    actionInputOf: (input) => operationOf(input).actionInputOf(input),
    refusalOfInput: (input) =>
      operationOf(input).refusalOfInput?.(input) ?? Effect.succeedNone,
    executeApproved: (frozenInput, approved) =>
      operationOf(frozenInput).executeApproved(frozenInput, approved),
    runAllowed: (decision, call, observers) =>
      operationOf(call.input).runAllowed(decision, call, observers),
  };
};

const rejoined = (
  { deferred }: AgentTool,
  joined: JoinedOperations,
  operations: readonly (readonly [string, AgentTool])[]
): AgentTool => ({
  ...joinedTool({ ...joined, operations: Object.fromEntries(operations) }),
  ...(deferred === undefined ? {} : { deferred }),
});

export const withSomeOperations = (
  tool: AgentTool,
  changed: (operation: AgentTool) => AgentTool | undefined
): AgentTool | undefined => {
  const { joined } = tool;
  if (joined === undefined) {
    return changed(tool);
  }
  const operations = Object.entries(joined.operations).flatMap(
    ([op, operation]) => {
      const kept = changed(operation);
      return kept === undefined ? [] : [[op, kept] as const];
    }
  );
  return operations.length === 0
    ? undefined
    : rejoined(tool, joined, operations);
};

export const withEachOperation = (
  tool: AgentTool,
  changed: (operation: AgentTool) => AgentTool
): AgentTool =>
  tool.joined === undefined
    ? changed(tool)
    : rejoined(
        tool,
        tool.joined,
        Object.entries(tool.joined.operations).map(
          ([op, operation]) => [op, changed(operation)] as const
        )
      );
