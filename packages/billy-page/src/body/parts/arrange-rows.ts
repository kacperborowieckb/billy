import type { SourceData } from "../../page-drawing.ts";

export interface TableCell {
  readonly data: SourceData;
  readonly text: string;
}

export interface TableRow {
  readonly item: SourceData;
  readonly cells: readonly TableCell[];
}

export interface TableOrder {
  readonly column: number;
  readonly direction: "ascending" | "descending";
}

const isMoment = (data: SourceData): data is string =>
  typeof data === "string" && /^\d{4}-\d{2}-\d{2}/u.test(data);

const compareCells = (left: TableCell, right: TableCell, locale: string) => {
  if (typeof left.data === "number" && typeof right.data === "number") {
    return left.data - right.data;
  }
  if (isMoment(left.data) && isMoment(right.data)) {
    return Date.parse(left.data) - Date.parse(right.data);
  }
  return left.text.localeCompare(right.text, locale, { numeric: true });
};

export const sortRows = (
  rows: readonly TableRow[],
  order: TableOrder | undefined,
  locale: string
) => {
  if (order === undefined) {
    return rows;
  }
  const { column, direction } = order;
  const hasData = ({ cells }: TableRow) =>
    (cells[column]?.data ?? null) !== null;
  const sign = direction === "ascending" ? 1 : -1;
  const sorted = rows.filter(hasData).toSorted((left, right) => {
    const [leftCell, rightCell] = [left.cells[column], right.cells[column]];
    return leftCell === undefined || rightCell === undefined
      ? 0
      : sign * compareCells(leftCell, rightCell, locale);
  });
  return [...sorted, ...rows.filter((row) => !hasData(row))];
};

export const filterRows = (
  rows: readonly TableRow[],
  search: string,
  locale: string
) => {
  const wanted = search.trim().toLocaleLowerCase(locale);
  return wanted === ""
    ? rows
    : rows.filter(({ cells }) =>
        cells.some(({ text }) =>
          text.toLocaleLowerCase(locale).includes(wanted)
        )
      );
};
