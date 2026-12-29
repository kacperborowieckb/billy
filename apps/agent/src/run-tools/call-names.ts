import { Option, Schema } from "effect";

import { requestedOpOf } from "../model-gateway/requested-op.ts";
import { operationKeyOf } from "./operation-names.ts";
import { opsOfTools } from "./ops-of-tools.ts";

export interface NamedCall {
  readonly toolName: string;
  readonly input: unknown;
}

const decodeSentInput = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Json)
);

export const sentCallOf = ({
  name,
  input,
}: {
  readonly name: string;
  readonly input: string;
}): NamedCall => ({
  toolName: name,
  input: Option.getOrUndefined(decodeSentInput(input)),
});

const opOfCall = ({ toolName, input }: NamedCall) => {
  const op = requestedOpOf(input);
  return op !== undefined && opsOfTools.get(toolName)?.includes(op) === true
    ? op
    : undefined;
};

export const callNameOf = (call: NamedCall) => {
  const op = opOfCall(call);
  return op === undefined ? call.toolName : `${call.toolName} (op ${op})`;
};

export const storedCallNameOf = ({
  toolName,
  frozenInput,
}: {
  readonly toolName: string;
  readonly frozenInput: unknown;
}) => callNameOf({ toolName, input: frozenInput });

export const callKeyOf = (call: NamedCall) => {
  const op = opOfCall(call);
  return op === undefined ? call.toolName : operationKeyOf(call.toolName, op);
};
