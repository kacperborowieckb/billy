import type { SourceData } from "../page-drawing.ts";

export interface Period {
  readonly kind: "day" | "month" | "moment";
  readonly start: Date;
}

const dayPattern = /^(?:week of )?(?<day>\d{4}-\d{2}-\d{2})$/u;
const monthPattern = /^\d{4}-\d{2}$/u;
const momentPattern = /^\d{4}-\d{2}-\d{2}T/u;

const periodFrom = (
  kind: Period["kind"],
  startText: string
): Period | undefined => {
  const start = new Date(startText);
  return Number.isNaN(start.getTime()) ? undefined : { kind, start };
};

export const periodOf = (data: SourceData): Period | undefined => {
  if (typeof data !== "string") {
    return undefined;
  }
  const day = dayPattern.exec(data)?.groups?.["day"];
  if (day !== undefined) {
    return periodFrom("day", day);
  }
  if (monthPattern.test(data)) {
    return periodFrom("month", data);
  }
  return momentPattern.test(data) ? periodFrom("moment", data) : undefined;
};
