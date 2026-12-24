import { Effect, Schema } from "effect";

import { MetricSchema } from "../routine/metric.ts";
import type { Metric } from "../routine/metric.ts";
import { PeriodSchema } from "../routine/routine-period.ts";
import { refused } from "./page-refused.ts";
import type { PageRefused } from "./page-refused.ts";
import { isKnownRelativeDate, periodOnDay } from "./relative-dates.ts";

const RelativePeriodSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^\{\{[^{}|]+\}\}$/u))
);

const PagePeriodSchema = Schema.Union([RelativePeriodSchema, PeriodSchema]);

export const PageQuerySchema = Schema.Struct({
  ...MetricSchema.fields,
  from: Schema.optionalKey(PagePeriodSchema),
  to: Schema.optionalKey(PagePeriodSchema),
  compareTo: Schema.optionalKey(
    Schema.Struct({ from: PagePeriodSchema, to: PagePeriodSchema })
  ),
});

export type PageQuery = typeof PageQuerySchema.Type;

export const TypedDaysReasonSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/\S/u)),
  Schema.annotate({
    description:
      "Only when from, to, or compareTo holds a typed day such as 2026-12-01: why this day must stay the same at each later open, such as the Owner named it.",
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
  { from, to, compareTo, ...rest }: PageQuery,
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

const daysOf = ({ from, to, compareTo }: PageQuery) =>
  [from, to, compareTo?.from, compareTo?.to].filter((day) => day !== undefined);

export const typedDaysMessageOf = (name: string, days: readonly string[]) =>
  `The query of the source ${name} holds typed days: ${days.join(", ")}. A typed day stays the same at each open, so under a word such as this week the page shows an old number as a new one. Write a relative date, such as from {{week}} with no to for this week, or leave both out for all the time. Only when the Owner means exactly this day, say why in typedDaysBecause of the source.`;

export const unknownDaysMessageOf = (name: string, days: readonly string[]) =>
  `The query of the source ${name} holds dates that code does not know: ${days.join(", ")}. Use {{today}}, {{week}}, or {{month}}, with a shift such as {{week - 3 weeks}}, and with no form.`;

interface QueryAtMaking {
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
