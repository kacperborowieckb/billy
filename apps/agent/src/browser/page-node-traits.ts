import type { ElementKind } from "./browser-look.ts";
import type { PageNode } from "./page-snapshot.ts";

export const kindsOfRoles: Readonly<Record<string, ElementKind>> = {
  link: "link",
  button: "button",
  tab: "button",
  option: "button",
  menuitem: "button",
  gridcell: "button",
  switch: "checkbox",
  checkbox: "checkbox",
  menuitemcheckbox: "checkbox",
  radio: "radio",
  menuitemradio: "radio",
  textbox: "field",
  searchbox: "field",
  combobox: "field",
};

const optionRoles: ReadonlySet<string> = new Set(["tab", "option", "gridcell"]);

export const isOptionRole = (role: string | undefined) =>
  optionRoles.has(role ?? "");

export const kindsOfInputTypes: Readonly<Record<string, ElementKind>> = {
  checkbox: "checkbox",
  radio: "radio",
  button: "button",
  submit: "button",
  reset: "button",
  image: "button",
  file: "file_upload",
};

export const attributeIs = (node: PageNode, name: string, value: string) =>
  node.attributes.get(name) === value;

const isTiny = ({ layout }: PageNode) =>
  layout !== undefined && (layout.width <= 1 || layout.height <= 1);

export const hidesItsContent = (node: PageNode) => {
  const { layout } = node;
  if (layout === undefined) {
    return false;
  }
  const { styles } = layout;
  return (
    styles.opacity === "0" ||
    (isTiny(node) && styles["overflow-x"] !== "visible")
  );
};

const transparentColor = /^rgba\(.+, 0\)$/u;

export const isTransparentText = ({ isText, layout }: PageNode) =>
  isText && transparentColor.test(layout?.styles.color ?? "");

export const paintsTextByBackground = ({ layout }: PageNode) =>
  layout?.styles["background-clip"]?.includes("text") === true;

export const isPainted = ({ layout }: PageNode) =>
  layout !== undefined &&
  layout.styles.visibility !== "hidden" &&
  layout.styles.visibility !== "collapse" &&
  layout.width > 0 &&
  layout.height > 0 &&
  layout.right > 0 &&
  layout.bottom > 0;

export const isDisabled = (node: PageNode) =>
  node.attributes.has("disabled") || attributeIs(node, "aria-disabled", "true");

export const isCrossedOut = ({ layout }: PageNode) =>
  layout?.styles["text-decoration-line"]?.includes("line-through") === true;

export const hasPointer = ({ layout }: PageNode) =>
  layout?.styles.cursor === "pointer";

const chosenClass = /(?:^|[\s_-])(?:selected|chosen)(?=$|\s)/iu;

const refusedClass = /(?:not|un|non)[_-]?(?:selected|chosen)/iu;

const isChosenByClass = (node: PageNode) => {
  const names = node.attributes.get("class") ?? "";
  return chosenClass.test(names) && !refusedClass.test(names);
};

export const isSelected = (node: PageNode) => {
  const current = node.attributes.get("aria-current");
  return (
    node.checked ||
    isChosenByClass(node) ||
    ["aria-selected", "aria-checked", "aria-pressed"].some((name) =>
      attributeIs(node, name, "true")
    ) ||
    (current !== undefined && current !== "false" && current !== "")
  );
};

const sourceTextOf = (node: PageNode): string =>
  node.isText ? node.source : node.children.map(sourceTextOf).join("");

export const optionNameOf = (option: PageNode) =>
  (option.attributes.get("label") ?? sourceTextOf(option))
    .replaceAll(/\s+/gu, " ")
    .trim();
