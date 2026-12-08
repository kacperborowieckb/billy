import { Effect, Schema } from "effect";

import type { CallClass } from "./call-class.ts";
import { valueSourceOf } from "./value-source.ts";
import type { DecidingValue, ValueSource } from "./value-source.ts";

export interface DecidingArgument {
  readonly argument: string;
  readonly deciding: DecidingValue;
}

export type DecidingArguments = readonly DecidingArgument[];

export type DecidingValuesOf<Input> = (
  input: Input
) => Effect.Effect<DecidingArguments, unknown>;

export type DecidingDeclaration<Input, ClassOfInput> =
  | {
      readonly callClass: "Read";
      readonly callClassOfInput?: undefined;
      readonly decidingValues?: DecidingValuesOf<Input> | undefined;
    }
  | {
      readonly callClass: "Read";
      readonly callClassOfInput: ClassOfInput;
      readonly decidingValues: DecidingValuesOf<Input>;
    }
  | {
      readonly callClass: Exclude<CallClass, "Read">;
      readonly callClassOfInput?: ClassOfInput | undefined;
      readonly decidingValues: DecidingValuesOf<Input>;
    };

export const decidingRoles = [
  "Target",
  "Recipient",
  "Argument",
  "Text",
  "TrackerValues",
] as const satisfies readonly DecidingValue["_tag"][];

export const valueSources = [
  "OwnerWords",
  "Outside",
] as const satisfies readonly ValueSource[];

export interface TracedValueSource {
  readonly argument: string;
  readonly role: DecidingValue["_tag"];
  readonly source: ValueSource;
}

export const tracedValueSourcesOf = (
  decidingArguments: DecidingArguments,
  ownerWords: string | undefined
): readonly TracedValueSource[] =>
  decidingArguments.map(({ argument, deciding }) => ({
    argument,
    role: deciding._tag,
    source: valueSourceOf(deciding, ownerWords),
  }));

export const noDecidingValues = () => Effect.succeed<DecidingArguments>([]);

export const textArgument = (
  argument: string,
  text: string | undefined
): DecidingArguments =>
  text === undefined
    ? []
    : [{ argument, deciding: { _tag: "Text", forms: [text] } }];

export const valueArgument = (
  argument: string,
  schema: Schema.Top,
  value: unknown
): DecidingArguments =>
  value === undefined
    ? []
    : [
        {
          argument,
          deciding: {
            _tag: "Argument",
            schema: Schema.toJsonSchemaDocument(schema).schema,
            value,
          },
        },
      ];

export interface LabelledRecord {
  readonly recordId: string;
  readonly labels: readonly string[];
}

export const targetArguments = (
  argument: string,
  recordIds: readonly (string | undefined)[],
  records: readonly LabelledRecord[]
): DecidingArguments =>
  recordIds.flatMap((recordId) =>
    recordId === undefined
      ? []
      : [
          {
            argument,
            deciding: {
              _tag: "Target" as const,
              labels: records
                .filter((record) => record.recordId === recordId)
                .flatMap(({ labels }) => labels),
              otherRecordLabels: records
                .filter((record) => record.recordId !== recordId)
                .flatMap(({ labels }) => labels),
            },
          },
        ]
  );
