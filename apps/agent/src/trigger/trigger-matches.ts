import { Effect, Schema } from "effect";

import { ScriptFailed } from "../code-mode/script-failure.ts";
import type { ScriptOutcome } from "../code-mode/script-runner.ts";
import { maxFireKeyCharacters } from "./trigger-values.ts";

const MatchValueSchema = Schema.Union([
  Schema.String,
  Schema.Finite,
  Schema.Boolean,
  Schema.Null,
]);

export const MatchValuesSchema = Schema.Record(Schema.String, MatchValueSchema);

export type MatchValues = typeof MatchValuesSchema.Type;

const MatchSchema = Schema.Struct({
  key: Schema.String.pipe(
    Schema.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(maxFireKeyCharacters)
    )
  ),
  values: MatchValuesSchema,
});

export type TriggerMatch = typeof MatchSchema.Type;

const MatchesSchema = Schema.Array(MatchSchema);

const MatchesJsonSchema = Schema.fromJsonString(MatchesSchema);

export const encodeMatches = Schema.encodeSync(MatchesJsonSchema);

export const decodeMatches = Schema.decodeUnknownSync(MatchesJsonSchema);

const MatchValuesJsonSchema = Schema.fromJsonString(MatchValuesSchema);

export const encodeMatchValues = Schema.encodeSync(MatchValuesJsonSchema);

export const decodeMatchValues = Schema.decodeUnknownSync(
  MatchValuesJsonSchema
);

const invalidMatches = (message: string) =>
  new ScriptFailed({
    kind: "invalid_outcome",
    message: `The check must return { values: [{ key, values }] } with a string key and flat values, and no intents: ${message}`,
  });

const oncePerKey = (matches: readonly TriggerMatch[]) => [
  ...new Map(matches.map((match) => [match.key, match])).values(),
];

export const matchesOf = (
  outcome: ScriptOutcome
): Effect.Effect<readonly TriggerMatch[], ScriptFailed> => {
  if ("noData" in outcome) {
    return Effect.succeed([]);
  }
  if ((outcome.intents?.length ?? 0) > 0) {
    return Effect.fail(invalidMatches("it returned intents"));
  }
  return Schema.decodeUnknownEffect(MatchesSchema, {
    onExcessProperty: "error",
  })(outcome.values).pipe(
    Effect.map(oncePerKey),
    Effect.mapError((issue) => invalidMatches(String(issue)))
  );
};
