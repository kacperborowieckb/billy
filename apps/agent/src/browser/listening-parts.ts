import { iconNameOf } from "./icon-name.ts";
import type { PageNode } from "./page-snapshot.ts";

const maxCellCharacters = 40;
const mostIconPixels = 100;

const tableParts: ReadonlySet<string> = new Set(["table", "tbody", "tr"]);

const pageParts: ReadonlySet<string> = new Set(["body", "html", "#document"]);

const daysOfWeek = 7;

const dayNumber = /^(?:~~)?(?:[1-9]|[12]\d|3[01])(?:~~)?$/u;

const isInWeek = ({ parent }: PageNode) =>
  parent?.children.filter(({ name }) => name === "td").length === daysOfWeek;

export const isTextInput = ({ name, attributes }: PageNode) =>
  name === "input" && (attributes.get("type") ?? "text") === "text";

export const isIcon = (node: PageNode) =>
  node.listensToClicks &&
  (node.layout?.width ?? 0) <= mostIconPixels &&
  (node.layout?.height ?? 0) <= mostIconPixels &&
  iconNameOf(node) !== undefined;

export const listensInsideLabel = (node: PageNode, label: PageNode) => {
  let around: PageNode | undefined = node;
  while (around !== undefined && around !== label) {
    if (around.listensToClicks) {
      return true;
    }
    around = around.parent;
  }
  return false;
};

export const isCellThatListens = (node: PageNode, text: string) => {
  if (node.name !== "td" || text === "" || text.length > maxCellCharacters) {
    return false;
  }
  const isDay = dayNumber.test(text) && isInWeek(node);
  let around = node.parent;
  while (around !== undefined && !pageParts.has(around.name)) {
    if (around.listensToClicks) {
      return true;
    }
    around = isDay || tableParts.has(around.name) ? around.parent : undefined;
  }
  return false;
};
