import type { SourceData } from "../../page-drawing.ts";
import { drawWhenPlaced } from "../draw-when-placed.ts";
import {
  nameOfPart,
  pathOfPart,
  readList,
  reportPart,
} from "../drawing-context.ts";
import { element } from "../element.ts";
import { noteNumber } from "../page-tables.ts";
import type { DrawPart } from "./draw-part.ts";
import type { FieldDrawing, ItemField } from "./item-field.ts";
import { drawFieldValue, fieldValueOf, itemFieldsOf } from "./item-field.ts";

const formAttribute = "data-form";

const hasWordWiderThanItsPlace = (table: Element) =>
  [...table.querySelectorAll("th, .value")].some(
    (place) => place.scrollWidth > place.clientWidth
  );

const chooseForm = (table: Element) => {
  table.setAttribute(formAttribute, "columns");
  if (hasWordWiderThanItsPlace(table)) {
    table.setAttribute(formAttribute, "lines");
  }
};

interface FactOfThing {
  readonly fact: ItemField;
  readonly item: SourceData;
  readonly name: string;
}

const drawFactCell = (
  drawing: FieldDrawing,
  { fact, item, name }: FactOfThing
) => {
  const value = fieldValueOf(drawing.context, item, fact);
  const cell = element("td", { "data-thing": name, role: "cell" }, [
    drawFieldValue(drawing, element("div", { class: "value" }), {
      field: fact,
      item,
      value,
    }),
  ]);
  if (fact.template.length === 0) {
    noteNumber(cell, value.data);
  }
  return cell;
};

export const drawComparison: DrawPart = (context, part, fillNodes) => {
  const label = nameOfPart(context, part);
  const facts = itemFieldsOf(context, part, "billy-fact");
  if (facts.length === 0) {
    reportPart(context, part, "wrong_type");
    return;
  }
  const namePath = `item.${part.getAttribute("name") ?? ""}`;
  const things = readList(context, pathOfPart(part)).map((item) => ({
    item,
    name: fieldValueOf(context, item, { path: namePath, format: undefined })
      .text,
  }));
  const table = element(
    "table",
    { role: "table", style: `--things: ${Math.max(1, things.length)}` },
    [
      element("caption", {}, [label]),
      element("thead", { role: "rowgroup" }, [
        element("tr", { role: "row" }, [
          element("td", { role: "cell" }),
          ...things.map(({ name }) =>
            element("th", { role: "columnheader", scope: "col" }, [name])
          ),
        ]),
      ]),
      element(
        "tbody",
        { role: "rowgroup" },
        facts.map((fact) =>
          element("tr", { role: "row" }, [
            element("th", { role: "rowheader", scope: "row" }, [fact.name]),
            ...things.map(({ item, name }) =>
              drawFactCell({ context, fillNodes }, { fact, item, name })
            ),
          ])
        )
      ),
    ]
  );
  part.replaceChildren(table);
  drawWhenPlaced(table, () => chooseForm(table));
};
