import { Effect, Schema } from "effect";

import type { OwnerWordsRule } from "../approval/tool-gate.ts";

export interface RecordedOwnerWords<Input, Target> {
  readonly ruleOf: (input: Input) => OwnerWordsRule;
  readonly valuesFoundIn: (
    target: Target,
    ownerWords: string
  ) => Effect.Effect<boolean, unknown>;
}

export const recordedOwnerWordsCheckOf = <Input, Target>(definition: {
  readonly inputSchema: Schema.Codec<Input, unknown>;
  readonly ownerWords?: RecordedOwnerWords<Input, Target> | undefined;
  readonly resolve?:
    | ((input: Input) => Effect.Effect<Target, unknown>)
    | undefined;
}) => {
  const { ownerWords, resolve } = definition;
  if (ownerWords === undefined || resolve === undefined) {
    return {};
  }
  return {
    ownerWordsCheck: {
      isInput: Schema.is(definition.inputSchema),
      ruleOf: ownerWords.ruleOf,
      valuesFoundIn: (input: Input, words: string) =>
        resolve(input).pipe(
          Effect.flatMap((target) => ownerWords.valuesFoundIn(target, words)),
          Effect.orElseSucceed(() => false)
        ),
    },
  };
};
