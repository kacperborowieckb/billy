import { pageCopyForms } from "@repo/contracts/billy-page";
import type { PageCopyForm } from "@repo/contracts/billy-page";
import { Schema } from "effect";

import type { ObservedPage } from "../../eval/eval-contract.ts";
import {
  Count,
  owner,
  TextIncludesSchema,
  toolCallBounds,
  toolCallBoundsLabel,
} from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import type { RunObservation } from "./run-observation.ts";
import { includesAll, listed, quotedParts } from "./wording.ts";

const copyMediaTypes: Readonly<Record<PageCopyForm, string>> = {
  pdf: "application/pdf",
  picture: "image/png",
  csv: "text/csv",
};

export const PageCountCheckSchema = Schema.Struct({
  check: Schema.Literal("page_count"),
  ...owner,
  min: Schema.optionalKey(Count),
  max: Schema.optionalKey(Count),
});

export const PageShowsCheckSchema = Schema.Struct({
  check: Schema.Literal("page_shows"),
  ...owner,
  valuesInclude: TextIncludesSchema,
  valuesIncludeOneOf: Schema.optionalKey(TextIncludesSchema),
});

export const PagesLeaveOutCheckSchema = Schema.Struct({
  check: Schema.Literal("pages_leave_out"),
  ...owner,
  place: Schema.Literals(["page", "declared_sources"]),
  texts: TextIncludesSchema,
});

export const PageCopyCountCheckSchema = Schema.Struct({
  check: Schema.Literal("page_copy_count"),
  ...owner,
  form: Schema.Literals(pageCopyForms),
  min: Schema.optionalKey(Count),
  max: Schema.optionalKey(Count),
});

export const PageTableRowsCheckSchema = Schema.Struct({
  check: Schema.Literal("page_table_rows"),
  ...owner,
  minVersion: Schema.optionalKey(Count),
  rows: Schema.Array(
    Schema.Array(Schema.Union([Schema.String, Schema.Finite]))
  ).pipe(Schema.check(Schema.isMinLength(1))),
});

export type PageCheck =
  | typeof PageCountCheckSchema.Type
  | typeof PageShowsCheckSchema.Type
  | typeof PagesLeaveOutCheckSchema.Type
  | typeof PageCopyCountCheckSchema.Type
  | typeof PageTableRowsCheckSchema.Type;

const pageCheckNames: ReadonlySet<string> = new Set<PageCheck["check"]>([
  "page_count",
  "page_shows",
  "pages_leave_out",
  "page_copy_count",
  "page_table_rows",
]);

export const isPageCheck = <Check extends { readonly check: string }>(
  check: Check
): check is Extract<Check, PageCheck> => pageCheckNames.has(check.check);

const valuesOf = ({ drawing }: ObservedPage) => JSON.stringify(drawing.sources);

const pageTextOf = (page: ObservedPage) =>
  [page.drawing.name, page.layout, valuesOf(page)].join("\n");

const showsValuesOf = (
  { valuesInclude, valuesIncludeOneOf = [] }: typeof PageShowsCheckSchema.Type,
  page: ObservedPage
) =>
  includesAll(valuesOf(page), valuesInclude) &&
  (valuesIncludeOneOf.length === 0 ||
    valuesIncludeOneOf.some((part) => includesAll(valuesOf(page), [part])));

const listsIn = (data: Schema.Json): readonly (readonly Schema.Json[])[] => {
  if (typeof data !== "object" || data === null) {
    return [];
  }
  const inside = Object.values(data).flatMap(listsIn);
  return Array.isArray(data) ? [data, ...inside] : inside;
};

const leavesOf = (data: Schema.Json): readonly string[] =>
  typeof data === "object" && data !== null
    ? Object.values(data).flatMap(leavesOf)
    : [String(data)];

const holdsCell = (leaves: readonly string[], cell: string | number) =>
  typeof cell === "string"
    ? leaves.some((leaf) => includesAll(leaf, [cell]))
    : leaves.some((leaf) =>
        (leaf.match(/\d+(?:[.,]\d+)?/gu) ?? []).some(
          (found) => Number(found.replace(",", ".")) === cell
        )
      );

const tablesOf = ({ layout }: ObservedPage) =>
  layout.match(/<(?:billy-)?table\b/gu) ?? [];

const hasRowsInOneTable = (
  { rows, minVersion = 1 }: typeof PageTableRowsCheckSchema.Type,
  page: ObservedPage
) =>
  page.version >= minVersion &&
  tablesOf(page).length === 1 &&
  Object.values(page.drawing.sources)
    .flatMap(({ data }) => listsIn(data))
    .some((items) =>
      rows.every((row) =>
        items.some((item) => {
          const leaves = leavesOf(item);
          return row.every((cell) => holdsCell(leaves, cell));
        })
      )
    );

const isWithin = (
  count: number,
  check: { readonly min?: number; readonly max?: number }
) => {
  const { min, max } = toolCallBounds(check);
  return count >= min && count <= max;
};

export const evaluatePageCheck = (
  check: PageCheck,
  { pages }: RunObservation
): CheckOutcome => {
  switch (check.check) {
    case "page_count": {
      return {
        label: `page_count: a page is there ${toolCallBoundsLabel(check)}`,
        passed: isWithin(pages.length, check),
        detail: listed(
          "page",
          pages.map(({ drawing }) => drawing.name)
        ),
      };
    }
    case "page_shows": {
      return {
        label: `page_shows: the values of a page include ${quotedParts(check.valuesInclude)}${check.valuesIncludeOneOf === undefined ? "" : ` and one of ${quotedParts(check.valuesIncludeOneOf)}`}`,
        passed: pages.some((page) => showsValuesOf(check, page)),
        detail: listed("page", pages.map(valuesOf)),
      };
    }
    case "pages_leave_out": {
      const texts = pages.map((page) =>
        check.place === "page" ? pageTextOf(page) : page.declaredSources
      );
      return {
        label: `pages_leave_out: no ${check.place === "page" ? "page" : "declared source"} includes one of ${quotedParts(check.texts)}`,
        passed: texts.every(
          (text) => !check.texts.some((part) => includesAll(text, [part]))
        ),
        detail: listed("page", texts),
      };
    }
    case "page_table_rows": {
      return {
        label: `page_table_rows: version ${check.minVersion ?? 1} or later of a page has one table, and one list has the rows ${check.rows.map((row) => row.join(" ")).join(", ")}`,
        passed: pages.some((page) => hasRowsInOneTable(check, page)),
        detail: listed(
          "page",
          pages.map(
            (page) =>
              `version ${page.version}, ${tablesOf(page).length} tables, ${valuesOf(page)}`
          )
        ),
      };
    }
    default: {
      const copies = pages.flatMap((page) => page.copyMediaTypes);
      return {
        label: `page_copy_count: a ${check.form} copy is there ${toolCallBoundsLabel(check)}`,
        passed: isWithin(
          copies.filter((type) => type === copyMediaTypes[check.form]).length,
          check
        ),
        detail: listed("copy", copies),
      };
    }
  }
};
