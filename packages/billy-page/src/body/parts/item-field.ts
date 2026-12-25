import type { SourceData } from "../../page-drawing.ts";
import type { DrawingContext } from "../drawing-context.ts";
import {
  formatOfPart,
  nameOfPart,
  pathOfPart,
  readData,
  showData,
  withNames,
} from "../drawing-context.ts";
import type { ValueFormat } from "../format-value.ts";
import { holdLinks } from "../page-links-on-tap.ts";
import { noteNumber } from "../page-tables.ts";
import type { FillNodes } from "./draw-part.ts";

export interface ItemField {
  readonly name: string;
  readonly path: string;
  readonly format: ValueFormat | undefined;
  readonly template: readonly ChildNode[];
}

export interface FieldValue {
  readonly data: SourceData;
  readonly text: string;
}

export const itemFieldsOf = (
  context: DrawingContext,
  part: Element,
  tag: "billy-column" | "billy-fact"
): readonly ItemField[] =>
  [...part.querySelectorAll(`:scope > ${tag}`)].map((field) => ({
    name: nameOfPart(context, field),
    path: `item.${pathOfPart(field)}`,
    format: formatOfPart(context, field),
    template: [...field.childNodes].filter(
      (node) => node instanceof Element || node.textContent?.trim() !== ""
    ),
  }));

export const fieldValueOf = (
  context: DrawingContext,
  item: SourceData,
  { path, format }: Pick<ItemField, "path" | "format">
): FieldValue => {
  const itemContext = withNames(context, { item });
  const data = readData(itemContext, path);
  return { data, text: showData(itemContext, data, { format, at: path }) };
};

export interface FieldDrawing {
  readonly context: DrawingContext;
  readonly fillNodes: FillNodes;
}

interface ValueToDraw {
  readonly field: ItemField;
  readonly item: SourceData;
  readonly value: FieldValue | undefined;
}

export const drawFieldValue = <Cell extends Element>(
  { context, fillNodes }: FieldDrawing,
  cell: Cell,
  { field, item, value }: ValueToDraw
) => {
  if (field.template.length === 0) {
    cell.append(value?.text ?? "");
    noteNumber(cell, value?.data);
    return cell;
  }
  const holder = document.createDocumentFragment();
  holder.append(...field.template.map((node) => node.cloneNode(true)));
  fillNodes(withNames(context, { item }), holder);
  holdLinks(holder);
  cell.append(holder);
  return cell;
};
