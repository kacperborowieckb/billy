import type { SourceData } from "../../page-drawing.ts";
import { isCopy } from "../copy-mode.ts";
import type { DrawingContext } from "../drawing-context.ts";
import {
  formatOfPart,
  nameOfPart,
  pathOfPart,
  readData,
  readList,
  reportPart,
  showData,
  withNames,
} from "../drawing-context.ts";
import { element } from "../element.ts";
import type { ValueFormat } from "../format-value.ts";
import { holdLinks } from "../page-links-on-tap.ts";
import { noteNumber } from "../page-tables.ts";
import type { TableCell, TableOrder, TableRow } from "./arrange-rows.ts";
import { filterRows, sortRows } from "./arrange-rows.ts";
import type { DrawPart, FillNodes } from "./draw-part.ts";

interface TableColumn {
  readonly name: string;
  readonly path: string;
  readonly format: ValueFormat | undefined;
  readonly template: readonly ChildNode[];
}

const columnsOf = (
  context: DrawingContext,
  part: Element
): readonly TableColumn[] =>
  [...part.querySelectorAll(":scope > billy-column")].map((column) => ({
    name: nameOfPart(context, column),
    path: `item.${pathOfPart(column)}`,
    format: formatOfPart(context, column),
    template: [...column.childNodes].filter(
      (node) => node instanceof Element || node.textContent?.trim() !== ""
    ),
  }));

const cellOf = (
  context: DrawingContext,
  item: SourceData,
  { path, format }: TableColumn
): TableCell => {
  const itemContext = withNames(context, { item });
  const data = readData(itemContext, path);
  return { data, text: showData(itemContext, data, { format, at: path }) };
};

const isNumberColumn = (rows: readonly TableRow[], column: number) =>
  rows.some(({ cells }) => typeof cells[column]?.data === "number") &&
  rows.every(({ cells }) => {
    const data = cells[column]?.data ?? null;
    return data === null || typeof data === "number";
  });

const nextOrder = (
  current: TableOrder | undefined,
  column: number
): TableOrder => ({
  column,
  direction:
    current?.column === column && current.direction === "ascending"
      ? "descending"
      : "ascending",
});

interface CellDrawing {
  readonly context: DrawingContext;
  readonly fillNodes: FillNodes;
  readonly columns: readonly TableColumn[];
}

const drawCell = (
  { context, fillNodes, columns }: CellDrawing,
  cell: Element,
  { row, index }: { readonly row: TableRow; readonly index: number }
) => {
  const template = columns[index]?.template ?? [];
  if (template.length === 0) {
    cell.append(row.cells[index]?.text ?? "");
    noteNumber(cell, row.cells[index]?.data);
    return cell;
  }
  const holder = document.createDocumentFragment();
  holder.append(...template.map((node) => node.cloneNode(true)));
  fillNodes(withNames(context, { item: row.item }), holder);
  holdLinks(holder);
  cell.append(holder);
  return cell;
};

export const drawTable: DrawPart = (context, part, fillNodes) => {
  const label = nameOfPart(context, part);
  const columns = columnsOf(context, part);
  if (columns.length === 0) {
    reportPart(context, part, "wrong_type");
    return;
  }
  const { locale } = context.owner;
  const rows = readList(context, pathOfPart(part)).map((item): TableRow => ({
    item,
    cells: columns.map((column) => cellOf(context, item, column)),
  }));
  const order = context.memory.remember<TableOrder | undefined>(
    `order ${label}`,
    undefined
  );
  const search = context.memory.remember(`search ${label}`, "");
  const canSort = !isCopy && part.hasAttribute("sort");
  const filterLabel = isCopy ? null : part.getAttribute("filter");
  const numberClass = columns.map((_, index) =>
    isNumberColumn(rows, index) ? "number" : undefined
  );

  const body = element("tbody");
  const count = element("p", { class: "count", role: "status" });
  const headers = columns.map(({ name }, index) =>
    element("th", { class: numberClass[index], scope: "col" }, [
      canSort
        ? element(
            "button",
            { "data-control": `${order.key} ${index}`, type: "button" },
            [name]
          )
        : name,
    ])
  );

  const showRows = () => {
    const shown = sortRows(
      filterRows(rows, search.get(), locale),
      order.get(),
      locale
    );
    body.replaceChildren(
      ...shown.map((row) =>
        element(
          "tr",
          {},
          columns.map((_, index) =>
            drawCell(
              { context, fillNodes, columns },
              element(index === 0 ? "th" : "td", {
                class: numberClass[index],
                scope: index === 0 ? "row" : undefined,
              }),
              { row, index }
            )
          )
        )
      )
    );
    for (const [index, header] of headers.entries()) {
      const current = order.get();
      if (current?.column === index) {
        header.setAttribute("aria-sort", current.direction);
      } else {
        header.removeAttribute("aria-sort");
      }
    }
    count.textContent =
      search.get().trim() === ""
        ? ""
        : `${shown.length} of ${rows.length} shown`;
  };

  for (const [index, header] of headers.entries()) {
    header.querySelector("button")?.addEventListener("click", () => {
      order.set(nextOrder(order.get(), index));
      showRows();
    });
  }
  const searchField = element("input", {
    "data-control": search.key,
    type: "search",
    value: search.get(),
  });
  searchField.addEventListener("input", () => {
    search.set(searchField.value);
    showRows();
  });

  part.replaceChildren(
    ...(filterLabel === null
      ? []
      : [
          element("label", { class: "filter" }, [
            element("span", {}, [filterLabel]),
            searchField,
          ]),
          count,
        ]),
    element(
      "div",
      { "aria-label": label, class: "scroll", role: "region", tabindex: 0 },
      [
        element("table", {}, [
          element("caption", {}, [label]),
          element("thead", {}, [element("tr", {}, headers)]),
          body,
        ]),
      ]
    )
  );
  showRows();
};
