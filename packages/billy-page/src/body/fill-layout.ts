import type { DrawingContext } from "./drawing-context.ts";
import { readData, readList, showData, withNames } from "./drawing-context.ts";
import type { ValueFormat } from "./format-value.ts";
import { valueFormatOf } from "./format-value.ts";
import { changesLink, holdLink } from "./page-links-on-tap.ts";
import { drawPart, isPart } from "./parts/draw-part.ts";

const valuePattern =
  /\{\{\s*(?<path>[^{}|]+?)\s*(?:\|\s*(?<format>\w+)\s*)?\}\}/gu;

const eachPattern = /^\s*(?<name>\w+)\s+in\s+(?<path>\S+)\s*$/u;

const eachAttribute = "data-each";
const ifAttribute = "data-if";

const partsOfItems = "billy-table, billy-chart";
const partsWithItemContent = "billy-column, billy-series";

const fillText = (
  context: DrawingContext,
  text: string,
  defaultFormat?: ValueFormat
) =>
  text.replaceAll(valuePattern, (_, path: string, formatName?: string) => {
    const format = valueFormatOf(formatName);
    if (formatName !== undefined && format === undefined) {
      context.report({ kind: "wrong_type", at: `${path} | ${formatName}` });
    }
    return showData(context, readData(context, path), {
      format: format ?? defaultFormat,
      at: path,
    });
  });

const isShown = (context: DrawingContext, condition: string) => {
  const isNegated = condition.trim().startsWith("!");
  const data = readData(context, condition.trim().replace(/^!/u, ""));
  const holds = Array.isArray(data) ? data.length > 0 : Boolean(data);
  return holds !== isNegated;
};

const fillAttributes = (context: DrawingContext, target: Element) => {
  for (const attribute of target.attributes) {
    if (attribute.value.includes("{{")) {
      attribute.value = fillText(context, attribute.value, "plain");
    }
  }
};

const repeat = (context: DrawingContext, target: Element) => {
  const rule = target.getAttribute(eachAttribute) ?? "";
  const { name, path } = eachPattern.exec(rule)?.groups ?? {};
  target.removeAttribute(eachAttribute);
  if (name === undefined || path === undefined) {
    context.report({ kind: "wrong_type", at: `${eachAttribute}="${rule}"` });
    target.remove();
    return;
  }
  for (const item of readList(context, path)) {
    const copy = target.cloneNode(true) as Element;
    target.before(copy);
    fillElement(withNames(context, { [name]: item }), copy);
  }
  target.remove();
};

const fillElement = (context: DrawingContext, target: Element) => {
  if (target.hasAttribute(eachAttribute)) {
    repeat(context, target);
    return;
  }
  const condition = target.getAttribute(ifAttribute);
  if (condition !== null && !isShown(context, condition)) {
    target.remove();
    return;
  }
  target.removeAttribute(ifAttribute);
  if (target.localName === "style") {
    return;
  }
  fillAttributes(context, target);
  if (changesLink(target)) {
    target.remove();
    return;
  }
  holdLink(target);
  if (target.matches(partsWithItemContent)) {
    return;
  }
  if (target.matches(partsOfItems)) {
    fillNodes(context, target);
  }
  if (isPart(target)) {
    drawPart(context, target, fillNodes);
    return;
  }
  fillNodes(context, target);
};

export const fillNodes = (
  context: DrawingContext,
  parent: Element | DocumentFragment
) => {
  const nodes = [...parent.childNodes];
  for (const node of nodes) {
    if (node instanceof Element) {
      fillElement(context, node);
    } else if (node instanceof Text && node.data.includes("{{")) {
      node.data = fillText(context, node.data);
    }
  }
};
