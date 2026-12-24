import { Schema } from "effect";

import { MetricSchema } from "./metric.ts";
import type { MetricFilter } from "./metric.ts";

const { aggregate, field, where, derived } = MetricSchema.fields;

export const PinnedQuerySchema = Schema.Struct({
  aggregate,
  field,
  where,
  derived,
});

export type PinnedQuery = typeof PinnedQuerySchema.Type;

export const PinnedMetricSchema = Schema.Struct({
  name: Schema.String,
  query: PinnedQuerySchema,
});

export type PinnedMetric = typeof PinnedMetricSchema.Type;

export const metricIdOf = (name: string) =>
  name.trim().toLowerCase().replaceAll(/\s+/gu, "-");

const filterText = ({ field: key, op, value }: MetricFilter) =>
  `${key} ${op} ${value}`;

export const pinnedMetricText = ({ name, query }: PinnedMetric) =>
  [
    `${name}: ${query.aggregate}`,
    ...(query.field === undefined ? [] : [`of ${query.field}`]),
    ...(query.where === undefined || query.where.length === 0
      ? []
      : [`where ${query.where.map(filterText).join(" and ")}`]),
    ...(query.derived ?? []).map(
      ({ key, expression }) => `with ${key} = ${expression}`
    ),
  ].join(" ");
