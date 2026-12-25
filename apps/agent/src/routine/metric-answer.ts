import { Result, Schema } from "effect";

import { aggregates } from "./metric.ts";
import type { QueryMissKind } from "./query-miss-kinds.ts";

const CellSchema = Schema.Union([Schema.Finite, Schema.String, Schema.Boolean]);

const AggregateValueSchema = Schema.Struct({
  value: Schema.NullOr(CellSchema),
  rows: Schema.Int,
  period: Schema.optionalKey(Schema.String),
  doneDays: Schema.optionalKey(Schema.Int),
  days: Schema.optionalKey(Schema.Int),
});

export type AggregateValue = typeof AggregateValueSchema.Type;

export const GroupValueSchema = Schema.Struct({
  group: Schema.String,
  ...AggregateValueSchema.fields,
});

export type GroupValue = typeof GroupValueSchema.Type;

const RangeValueSchema = Schema.Struct({
  from: Schema.NullOr(Schema.String),
  to: Schema.String,
  ...AggregateValueSchema.fields,
});

const MetricAnswerSchema = Schema.Struct({
  aggregate: Schema.Literals(aggregates),
  field: Schema.optionalKey(Schema.String),
  unit: Schema.optionalKey(Schema.String),
  includesDrafts: Schema.Boolean,
  from: Schema.NullOr(Schema.String),
  to: Schema.String,
  result: Schema.Union([
    AggregateValueSchema,
    Schema.Struct({ groups: Schema.Array(GroupValueSchema) }),
    Schema.Struct({
      first: RangeValueSchema,
      second: RangeValueSchema,
      difference: Schema.NullOr(Schema.Finite),
    }),
  ]),
});

export type MetricAnswer = typeof MetricAnswerSchema.Type;

export type Refused =
  | { readonly _tag: "Invalid"; readonly problems: readonly string[] }
  | { readonly _tag: "OverLimit"; readonly reason: string }
  | {
      readonly _tag: "Unsupported";
      readonly kind: QueryMissKind;
      readonly reason: string;
    };

export type MetricOutcome =
  | { readonly _tag: "Answered"; readonly answer: MetricAnswer }
  | Refused;

export type Checked<A> = Result.Result<A, Refused>;

export const invalid = (problem: string) =>
  Result.fail<Refused>({ _tag: "Invalid", problems: [problem] });

export const overLimit = (reason: string) =>
  Result.fail<Refused>({ _tag: "OverLimit", reason });

export const unsupported = (kind: QueryMissKind, reason: string) =>
  Result.fail<Refused>({ _tag: "Unsupported", kind, reason });
