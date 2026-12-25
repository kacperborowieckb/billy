import type { SourceData } from "../../page-drawing.ts";
import type { DrawingContext } from "../drawing-context.ts";
import { showData } from "../drawing-context.ts";
import type { OwnerFormat, ValueFormat } from "../format-value.ts";
import { formatPeriod, noValueText } from "../format-value.ts";
import type { Period } from "../period.ts";
import { periodOf } from "../period.ts";

const day: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };

const shortForms: Readonly<Record<Period["kind"], Intl.DateTimeFormatOptions>> =
  {
    day,
    month: { month: "short" },
    moment: day,
  };

const formsThatTellMore: typeof shortForms = {
  day: { ...day, year: "numeric" },
  month: { month: "short", year: "numeric" },
  moment: { ...day, hour: "2-digit", minute: "2-digit" },
};

const shortNamesOf = (
  periods: readonly (Period | undefined)[],
  owner: OwnerFormat
) => {
  const namesIn = (forms: typeof shortForms) =>
    periods.map((period) =>
      period === undefined
        ? noValueText
        : formatPeriod(period, forms[period.kind], owner)
    );
  const names = namesIn(shortForms);
  const starts = new Set(periods.map((period) => period?.start.getTime()));
  return new Set(names).size === starts.size
    ? names
    : namesIn(formsThatTellMore);
};

const formatsOfPeriods: readonly (ValueFormat | undefined)[] = [
  undefined,
  "date",
  "day",
];

const isNumberText = (text: string) =>
  text.trim() !== "" && Number.isFinite(Number(text));

const isNameOfThing = (data: SourceData) =>
  typeof data === "string" &&
  periodOf(data) === undefined &&
  !isNumberText(data);

export interface AxisNames {
  readonly short: readonly string[];
  readonly full: readonly string[];
  readonly areThings: boolean;
}

export const axisNamesOf = (
  context: DrawingContext,
  places: readonly SourceData[],
  { format, at }: { readonly format: ValueFormat | undefined; at: string }
): AxisNames => {
  const periods = places.map(periodOf);
  const showsPeriods =
    formatsOfPeriods.includes(format) &&
    places.every((data, index) => data === null || periods[index]);
  const full = places.map((data, index) =>
    showData(context, data, {
      format:
        format ??
        (showsPeriods && periods[index]?.kind !== "moment"
          ? "date"
          : undefined),
      at,
    })
  );
  return {
    short: showsPeriods ? shortNamesOf(periods, context.owner) : full,
    full,
    areThings: places.some(isNameOfThing),
  };
};
