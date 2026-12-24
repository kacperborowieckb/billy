import type { PageTable, PageTableCell } from "@repo/billy-page/drawing";

export interface CsvSource {
  readonly label: string;
  readonly readAt: string;
  readonly problem: string;
}

const formulaStart =
  /(?<before>^|[;\t\r\n])(?<space>[\s"]*)(?=[=+\-@＝＋－＠])/gu;

const asPlainText = (text: string) =>
  text.replaceAll(formulaStart, "$<before>$<space>'");

const cellOf = (cell: PageTableCell) => {
  const text = typeof cell === "number" ? String(cell) : asPlainText(cell);
  return /[",;\t\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

const linesOf = (rows: readonly (readonly PageTableCell[])[]) =>
  rows.map((row) => row.map(cellOf).join(","));

const tableLines = ({ name, rows }: PageTable) => [
  ...(name === "" ? [] : linesOf([[name]])),
  ...linesOf(rows),
  "",
];

const sourceLines = (sources: readonly CsvSource[], timeZone: string) =>
  linesOf([
    ["Source", `As of (${timeZone})`, "Problem"],
    ...sources.map(({ label, readAt, problem }) => [label, readAt, problem]),
  ]);

export const csvOf = (
  tables: readonly PageTable[],
  sources: readonly CsvSource[],
  timeZone: string
) =>
  `${[...tables.flatMap(tableLines), ...sourceLines(sources, timeZone)].join("\r\n")}\r\n`;
