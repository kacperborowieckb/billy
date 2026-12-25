import { Effect, Schema } from "effect";

import { picksOneEntry } from "../routine/metric-aggregates.ts";
import type { PickedEntry } from "../routine/metric-aggregates.ts";
import { GroupValueSchema } from "../routine/metric-answer.ts";
import { MetricSchema } from "../routine/metric.ts";
import type { Metric } from "../routine/metric.ts";
import { PeriodSchema } from "../routine/routine-period.ts";
import { FieldKeySchema } from "../routine/tracker-fields.ts";
import { refused } from "./page-refused.ts";
import type { PageRefused } from "./page-refused.ts";
import { isKnownRelativeDate, periodOnDay } from "./relative-dates.ts";

const RelativePeriodSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^\{\{[^{}|]+\}\}$/u))
);

const PagePeriodSchema = Schema.Union([RelativePeriodSchema, PeriodSchema]);

const pagePeriod = {
  from: Schema.optionalKey(PagePeriodSchema),
  to: Schema.optionalKey(PagePeriodSchema),
};

const MoreOfGroupSchema = Schema.Struct({
  key: FieldKeySchema,
  aggregate: Schema.optionalKey(MetricSchema.fields.aggregate),
  field: MetricSchema.fields.field,
  where: MetricSchema.fields.where,
  ...pagePeriod,
});

type MoreOfGroup = typeof MoreOfGroupSchema.Type;

export const PageQuerySchema = Schema.Struct({
  ...MetricSchema.fields,
  ...pagePeriod,
  compareTo: Schema.optionalKey(
    Schema.Struct({ from: PagePeriodSchema, to: PagePeriodSchema })
  ),
  also: Schema.optionalKey(
    Schema.Array(MoreOfGroupSchema).pipe(
      Schema.annotate({
        description:
          "Only with groupBy: more values for each group, so that one table row or one place of a chart has them all. Each item of result.groups gets the value under its key. An entry with a field and no aggregate shows this field of the one entry that gave value, such as the reps of the set with the best weight, and takes no where, from, or to. Another entry with no where, from, or to takes the one of the query.",
      })
    )
  ),
});

export type PageQuery = typeof PageQuerySchema.Type;

export const TypedDaysReasonSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/\S/u)),
  Schema.annotate({
    description:
      "Only when from, to, or compareTo of a query, or an argument of a service read, holds a typed day such as 2026-12-01: why this day must stay the same at each later open, such as the Owner named it.",
  })
);

const isRelative = (day: string) => day.startsWith("{{");

const endOnDay = (
  { from, to }: { readonly from?: string | undefined; readonly to: string },
  today: string
) => {
  const hasBegun = from === undefined || periodOnDay(from, today) <= today;
  const end = periodOnDay(to, today);
  return hasBegun && end > today ? today : end;
};

export const metricOnDay = (
  { from, to, compareTo, also: _asItsOwnMetric, ...rest }: PageQuery,
  today: string
): Metric => ({
  ...rest,
  ...(from === undefined ? {} : { from: periodOnDay(from, today) }),
  ...(to === undefined ? {} : { to: endOnDay({ from, to }, today) }),
  ...(compareTo === undefined
    ? {}
    : {
        compareTo: {
          from: periodOnDay(compareTo.from, today),
          to: endOnDay(compareTo, today),
        },
      }),
});

export const queryOfMore = (
  { also: _others, compareTo: _oneValueOnly, ...query }: PageQuery,
  { key: _name, aggregate = "last", ...more }: MoreOfGroup
): PageQuery => {
  const { field: _fieldOfFirst, ...shared } = query;
  return { ...shared, ...more, aggregate };
};

export const pickedEntryOf = (
  { aggregate, field }: PageQuery,
  more: MoreOfGroup
): PickedEntry | undefined =>
  more.aggregate === undefined &&
  field !== undefined &&
  picksOneEntry(aggregate)
    ? { aggregate, field }
    : undefined;

const daysOf = ({ from, to, compareTo, also = [] }: PageQuery) =>
  [
    from,
    to,
    compareTo?.from,
    compareTo?.to,
    ...also.flatMap((more) => [more.from, more.to]),
  ].filter((day) => day !== undefined);

export const typedDaysMessageOf = (name: string, days: readonly string[]) =>
  `The query of the source ${name} holds typed days: ${days.join(", ")}. A typed day stays the same at each open, so under a word such as this week the page shows an old number as a new one. Write a relative date, such as from {{week}} with no to for this week, or leave both out for all the time. Only when the Owner means exactly this day, say why in typedDaysBecause of the source.`;

export const unknownDaysMessageOf = (name: string, days: readonly string[]) =>
  `The query of the source ${name} holds dates that code does not know: ${days.join(", ")}. Use {{today}}, {{week}}, or {{month}}, with a shift such as {{week - 3 weeks}}, and with no form.`;

export const alsoNeedsGroupsMessageOf = (name: string) =>
  `The query of the source ${name} has also with no groupBy. also gives more values for each group. For one more total, add one more source.`;

export const alsoKeysMessageOf = (name: string, keys: readonly string[]) =>
  `In also of the source ${name}, these keys are used two times or are a field of each group already: ${keys.join(", ")}. Give each value its own key.`;

export const alsoNeedsEntryMessageOf = (
  name: string,
  keys: readonly string[]
) =>
  `In also of the source ${name}, these keys have no aggregate: ${keys.join(", ")}. With no aggregate, the value comes from the one entry that gave value, so the query needs max, min, best, or last with a field, and the entry of also needs a field and no where, from, or to of its own. Else give it an aggregate.`;

const keysOfEachGroup = Object.keys(GroupValueSchema.fields);

const hasOwnRows = ({ where, from, to }: MoreOfGroup) =>
  [where, from, to].some((own) => own !== undefined);

const takenKeysIn = (also: readonly MoreOfGroup[]) => {
  const keys = also.map(({ key }) => key);
  return keys.filter(
    (key, index) => keysOfEachGroup.includes(key) || keys.indexOf(key) < index
  );
};

export const refuseUnusableAlso = ({
  name,
  query,
}: Pick<QueryAtMaking, "name" | "query">): Effect.Effect<void, PageRefused> => {
  const { also = [], groupBy } = query;
  if (also.length > 0 && groupBy === undefined) {
    return Effect.fail(refused(alsoNeedsGroupsMessageOf(name)));
  }
  const ofNoEntry = also.filter(
    (more) =>
      more.aggregate === undefined &&
      (more.field === undefined ||
        hasOwnRows(more) ||
        pickedEntryOf(query, more) === undefined)
  );
  if (ofNoEntry.length > 0) {
    return Effect.fail(
      refused(
        alsoNeedsEntryMessageOf(
          name,
          ofNoEntry.map(({ key }) => key)
        )
      )
    );
  }
  const taken = takenKeysIn(also);
  return taken.length > 0
    ? Effect.fail(refused(alsoKeysMessageOf(name, taken)))
    : Effect.void;
};

export interface QueryAtMaking {
  readonly name: string;
  readonly query: PageQuery;
  readonly typedDaysBecause?: string;
}

export const refuseTypedDays = ({
  name,
  query,
  typedDaysBecause,
}: QueryAtMaking): Effect.Effect<void, PageRefused> => {
  const days = daysOf(query);
  const unknown = days.filter(
    (day) => isRelative(day) && !isKnownRelativeDate(day)
  );
  if (unknown.length > 0) {
    return Effect.fail(refused(unknownDaysMessageOf(name, unknown)));
  }
  const typed = days.filter((day) => !isRelative(day));
  return typed.length > 0 && typedDaysBecause === undefined
    ? Effect.fail(refused(typedDaysMessageOf(name, typed)))
    : Effect.void;
};
