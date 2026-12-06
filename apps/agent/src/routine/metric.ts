import { Schema } from "effect";

import { askedMissKinds } from "./query-miss-kinds.ts";
import { FieldKeySchema } from "./routine-change.ts";
import { PeriodSchema } from "./routine-period.ts";

export const aggregates = [
  "count",
  "sum",
  "average",
  "min",
  "max",
  "last",
  "best",
  "streak",
  "distinct_count",
  "done_rate",
] as const;

export type Aggregate = (typeof aggregates)[number];

export const filterOperators = ["=", "!=", ">", ">=", "<", "<="] as const;

export type FilterOperator = (typeof filterOperators)[number];

export const periodGroups = [
  "day",
  "week",
  "month",
  "weekday",
  "weekpart",
] as const;

export type PeriodGroup = (typeof periodGroups)[number];

export const maxRowsRead = 10_000;

export const maxGroups = 50;

export const maxDerivedFields = 5;

export const maxFilters = 10;

export const overRowLimitReason = `the query reads more than ${maxRowsRead} entries; give a shorter from..to`;

const FilterSchema = Schema.Struct({
  field: Schema.String,
  op: Schema.Literals(filterOperators),
  value: Schema.Union([Schema.Finite, Schema.String, Schema.Boolean]),
});

export type MetricFilter = typeof FilterSchema.Type;

const GroupBySchema = Schema.Union([
  Schema.Struct({ period: Schema.Literals(periodGroups) }),
  Schema.Struct({ field: Schema.String }),
  Schema.Struct({ routineDays: Schema.String }),
]);

export type MetricGroupBy = typeof GroupBySchema.Type;

const DerivedFieldSchema = Schema.Struct({
  key: FieldKeySchema,
  expression: Schema.String,
});

export type DerivedFieldRequest = typeof DerivedFieldSchema.Type;

const RangeSchema = Schema.Struct({ from: PeriodSchema, to: PeriodSchema });

export type MetricRange = typeof RangeSchema.Type;

export const MetricSchema = Schema.Struct({
  aggregate: Schema.Literals(aggregates),
  field: Schema.optionalKey(Schema.String),
  where: Schema.optionalKey(Schema.Array(FilterSchema)),
  from: Schema.optionalKey(PeriodSchema),
  to: Schema.optionalKey(PeriodSchema),
  groupBy: Schema.optionalKey(GroupBySchema),
  compareTo: Schema.optionalKey(RangeSchema),
  derived: Schema.optionalKey(Schema.Array(DerivedFieldSchema)),
  drafts: Schema.optionalKey(Schema.Boolean),
});

export type Metric = typeof MetricSchema.Type;

export const metricGrammar = [
  "query {aggregate, field?, where?: [{field, op, value}], from?, to?, groupBy?, compareTo?: {from, to}, derived?: [{key, expression}], drafts?}.",
  `aggregate: count, sum, average, min, max, last, best (the highest value and its day), streak (done days in a row up to to or today), distinct_count, done_rate (done days of all days from..to).`,
  `op: ${filterOperators.join(" ")}. An amount value is a number in the current unit of the field, or a text like "80 kg".`,
  `groupBy: {period: ${periodGroups.join("|")}}, {field: key}, or {routineDays: routineId} (days with a done entry of that Routine against other days).`,
  "derived: an expression of + - * / of fields and numbers, and e1rm(weight, reps). A workout set Tracker also has volume (weight x reps x sets) and e1rm.",
  `A question outside this grammar: op cannot_compute with kind ${askedMissKinds.join(", ")}.`,
  `Limits: ${maxRowsRead} entries read, ${maxGroups} groups, derived fields use only Tracker fields (1 level), ${maxFilters} filters, ${maxDerivedFields} derived fields, 1 query for each call. Dates are YYYY-MM-DD.`,
].join(" ");
