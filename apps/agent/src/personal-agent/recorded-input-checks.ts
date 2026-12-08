import { Schema } from "effect";
import type { Effect } from "effect";

type InputHolds<Input> = ((input: Input) => boolean) | undefined;

interface InputCheckDefinitions<Input> {
  readonly inputSchema: Schema.Codec<Input, unknown>;
  readonly undoable?: InputHolds<Input>;
  readonly changesRoutine?: InputHolds<Input>;
  readonly storesStandingInstruction?: InputHolds<Input>;
  readonly marksItsWorkUntrusted?: InputHolds<Input>;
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
  changesRoutine,
  storesStandingInstruction,
  marksItsWorkUntrusted,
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
  ...(changesRoutine === undefined
    ? {}
    : { routineChange: inputCheckOf(inputSchema, changesRoutine) }),
  ...(storesStandingInstruction === undefined
    ? {}
    : {
        standingInstruction: inputCheckOf(
          inputSchema,
          storesStandingInstruction
        ),
      }),
  ...(marksItsWorkUntrusted === undefined
    ? {}
    : {
        marksItsWorkUntrusted: inputCheckOf(inputSchema, marksItsWorkUntrusted),
      }),
});
