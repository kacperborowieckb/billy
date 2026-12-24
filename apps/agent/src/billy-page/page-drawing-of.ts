import type { PageDrawing } from "@repo/billy-page/drawing";
import type { PageSource } from "@repo/contracts/billy-page";
import { DateTime, Option } from "effect";

import type { PageContent } from "./billy-pages.ts";
import type { FrozenSource } from "./page-source.ts";
import type { PageValue } from "./page-value.ts";

export const noValueKeptProblem = "I have no last value for this.";

export const shownValueOf = (
  { label }: Pick<FrozenSource, "label">,
  value: Pick<PageValue, "data" | "readAt"> | undefined
): PageSource =>
  value === undefined
    ? { label, data: null, readAt: "", problem: noValueKeptProblem }
    : { label, data: value.data, readAt: value.readAt };

export const pageDrawingOf = (
  { name, layout, locale, sources }: PageContent,
  values: readonly PageValue[],
  timeZone: Option.Option<DateTime.TimeZone.Named>
): PageDrawing => ({
  name,
  layout,
  locale,
  timeZone: Option.match(timeZone, {
    onNone: () => "UTC",
    onSome: DateTime.zoneToString,
  }),
  sources: Object.fromEntries(
    sources.map((source) => [
      source.name,
      shownValueOf(
        source,
        values.find((value) => value.source === source.name)
      ),
    ])
  ),
});
