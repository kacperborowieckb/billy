import type { SourceData } from "../page-drawing.ts";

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

const dayWithNoHour: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
};

const isCalendarDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/u.test(text);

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

const formatMoment = (
  text: string,
  options: Intl.DateTimeFormatOptions,
  { locale, timeZone }: OwnerFormat
) => {
  const moment = new Date(text);
  return Number.isNaN(moment.getTime())
    ? undefined
    : new Intl.DateTimeFormat(locale, {
        ...options,
        timeZone: isCalendarDay(text) ? "UTC" : timeZone,
      }).format(moment);
};

const formatDay = (day: string, format: ValueFormat, owner: OwnerFormat) =>
  format === "time"
    ? ""
    : formatMoment(
        day,
        format === "datetime" ? dayWithNoHour : (dateFormats[format] ?? {}),
        owner
      );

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
    const options = dateFormats[format];
    if (options === undefined) {
      return undefined;
    }
    return isCalendarDay(data)
      ? formatDay(data, format, owner)
      : formatMoment(data, options, owner);
  }
  return typeof data === "boolean" && format === undefined
    ? String(data)
    : undefined;
};
