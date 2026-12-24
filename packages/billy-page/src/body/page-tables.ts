import type { PageTable, PageTableCell } from "../page-drawing.ts";

const numbersOfCells = new WeakMap<Element, number>();

export const noteNumber = (cell: Element, value: unknown) => {
  if (typeof value === "number") {
    numbersOfCells.set(cell, value);
  }
};

const textOf = (target: Element | null) =>
  (target?.textContent ?? "").replaceAll(/\s+/gu, " ").trim();

const cellOf = (cell: Element): PageTableCell =>
  numbersOfCells.get(cell) ?? textOf(cell);

const tableOf = (table: HTMLTableElement): PageTable => ({
  name: textOf(table.caption),
  rows: [...table.rows].map((row) => [...row.cells].map(cellOf)),
});

export const tablesIn = (main: Element): readonly PageTable[] =>
  [...main.querySelectorAll("table")].map(tableOf);
