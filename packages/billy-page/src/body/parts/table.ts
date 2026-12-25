import { isCopy } from "../copy-mode.ts";
import {
  nameOfPart,
  pathOfPart,
  readList,
  reportPart,
} from "../drawing-context.ts";
import { element } from "../element.ts";
import type { TableOrder, TableRow } from "./arrange-rows.ts";
import { filterRows, sortRows } from "./arrange-rows.ts";
import type { DrawPart } from "./draw-part.ts";
import { drawFieldValue, fieldValueOf, itemFieldsOf } from "./item-field.ts";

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

export const drawTable: DrawPart = (context, part, fillNodes) => {
  const label = nameOfPart(context, part);
  const columns = itemFieldsOf(context, part, "billy-column");
  if (columns.length === 0) {
    reportPart(context, part, "wrong_type");
    return;
  }
  const { locale } = context.owner;
  const rows = readList(context, pathOfPart(part)).map((item): TableRow => ({
    item,
    cells: columns.map((column) => fieldValueOf(context, item, column)),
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
          columns.map((column, index) =>
            drawFieldValue(
              { context, fillNodes },
              element(index === 0 ? "th" : "td", {
                class: numberClass[index],
                scope: index === 0 ? "row" : undefined,
              }),
              { field: column, item: row.item, value: row.cells[index] }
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
