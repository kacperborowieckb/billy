import { Schema } from "effect";
import type { Effect } from "effect";

import type { StandingInstructionOfInput } from "../approval/standing-instruction.ts";
import type { InputOwnerValuesNeeded } from "../model-gateway/input-owner-words.ts";

type InputHolds<Input> = ((input: Input) => boolean) | undefined;

export interface RecordedWriteDeclarations<Input> {
  readonly undoable?: InputHolds<Input>;
  readonly changesSeveralRecords?: InputHolds<Input>;
  readonly ownerValuesNeededOf?:
    | InputOwnerValuesNeeded<Input>["of"]
    | undefined;
  readonly storesStandingInstruction?:
    | StandingInstructionOfInput<Input>
    | undefined;
}

interface InputCheckDefinitions<
  Input,
> extends RecordedWriteDeclarations<Input> {
  readonly inputSchema: Schema.Codec<Input, unknown>;
  readonly hasExternalEffectOf?:
    | ((input: Input) => Effect.Effect<boolean>)
    | undefined;
}

const inputCheckOf = <Input>(
  inputSchema: Schema.Codec<Input, unknown>,
  holds: (input: Input) => boolean
) => ({ isInput: Schema.is(inputSchema), holds });

export const inputChecksOf = <Input>({
  inputSchema,
  undoable,
  changesSeveralRecords,
  ownerValuesNeededOf,
  storesStandingInstruction,
  hasExternalEffectOf,
}: InputCheckDefinitions<Input>) => ({
  ...(hasExternalEffectOf === undefined
    ? {}
    : {
        externalEffectOfInput: {
          isInput: Schema.is(inputSchema),
          of: hasExternalEffectOf,
        },
      }),
  ...(undoable === undefined
    ? {}
    : { undoable: inputCheckOf(inputSchema, undoable) }),
  ...(changesSeveralRecords === undefined
    ? {}
    : { severalRecords: inputCheckOf(inputSchema, changesSeveralRecords) }),
  ...(ownerValuesNeededOf === undefined
    ? {}
    : {
        ownerValuesNeeded: {
          isInput: Schema.is(inputSchema),
          of: ownerValuesNeededOf,
        },
      }),
  ...(storesStandingInstruction === undefined
    ? {}
    : {
        standingInstruction: {
          isInput: Schema.is(inputSchema),
          of: storesStandingInstruction,
        },
      }),
});
