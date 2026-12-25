import type { SourceData } from "../page-drawing.ts";
import type { Period } from "./period.ts";
import { periodOf } from "./period.ts";

export const valueFormats = [
  "plain",
  "number",
  "percent",
  "date",
  "day",
  "time",
  "datetime",
] as const;

export type ValueFormat = (typeof valueFormats)[number];

export const noValueText = "–";

const dateFormats: Partial<Record<ValueFormat, Intl.DateTimeFormatOptions>> = {
  date: { day: "numeric", month: "short", year: "numeric" },
  day: { weekday: "short", day: "numeric", month: "short" },
  time: { hour: "2-digit", minute: "2-digit" },
  datetime: {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  },
};

const formatsOfPeriod: Readonly<Record<"day" | "month", typeof dateFormats>> = {
  day: { ...dateFormats, datetime: { day: "numeric", month: "short" } },
  month: {
    date: { month: "short", year: "numeric" },
    day: { month: "short" },
    datetime: { month: "short", year: "numeric" },
  },
};

export interface OwnerFormat {
  readonly locale: string;
  readonly timeZone: string;
}

export const valueFormatOf = (name: string | null | undefined) =>
  valueFormats.find((format) => format === name);

const formatNumber = (value: number, format: ValueFormat, locale: string) =>
  new Intl.NumberFormat(locale, {
    maximumFractionDigits: format === "percent" ? 0 : 2,
    style: format === "percent" ? "percent" : "decimal",
  }).format(value);

export const formatPeriod = (
  { kind, start }: Period,
  options: Intl.DateTimeFormatOptions,
  { locale, timeZone }: OwnerFormat
) =>
  new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: kind === "moment" ? timeZone : "UTC",
  }).format(start);

const formatText = (text: string, format: ValueFormat, owner: OwnerFormat) => {
  const period = periodOf(text);
  if (period !== undefined && period.kind !== "moment") {
    return format === "time"
      ? ""
      : formatPeriod(period, formatsOfPeriod[period.kind][format] ?? {}, owner);
  }
  const start = period?.start ?? new Date(text);
  return Number.isNaN(start.getTime())
    ? undefined
    : formatPeriod({ kind: "moment", start }, dateFormats[format] ?? {}, owner);
};

export const formatValue = (
  data: SourceData,
  format: ValueFormat | undefined,
  owner: OwnerFormat
): string | undefined => {
  if (data === null) {
    return noValueText;
  }
  if (format === "plain") {
    return typeof data === "object" ? undefined : String(data);
  }
  if (typeof data === "number") {
    return format !== undefined && format in dateFormats
      ? undefined
      : formatNumber(data, format ?? "number", owner.locale);
  }
  if (typeof data === "string") {
    if (format === undefined) {
      return data;
    }
    return format in dateFormats ? formatText(data, format, owner) : undefined;
  }
  return typeof data === "boolean" && format === undefined
    ? String(data)
    : undefined;
};
