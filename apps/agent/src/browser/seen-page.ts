import { unusableMark } from "./browser-look.ts";
import type { ElementKind, PagePart } from "./browser-look.ts";
import {
  attributeIs,
  hasPointer,
  hidesItsContent,
  isCrossedOut,
  isDisabled,
  isPainted,
  isTransparentText,
  kindsOfInputTypes,
  kindsOfRoles,
  paintsTextByBackground,
} from "./page-node-traits.ts";
import type { PageNode } from "./page-snapshot.ts";

const markStart = "\uFDD0";
const markEnd = "\uFDD1";
const marks = new RegExp(`[${markStart}${markEnd}]`, "gu");
const elementMark = new RegExp(`${markStart}(\\d+)${markEnd}\\s*`, "u");

const inlineDisplays: ReadonlySet<string> = new Set(["inline", "contents"]);

const spacedDisplays: ReadonlySet<string> = new Set([
  "inline-block",
  "inline-flex",
  "inline-grid",
  "inline-table",
  "table-cell",
]);

const controlNames: ReadonlySet<string> = new Set([
  "input",
  "select",
  "textarea",
]);

export interface SeenNode {
  readonly node: PageNode;
  readonly visible: boolean;
  readonly crossedOut: boolean;
  readonly disabled: boolean;
  readonly pointerInherited: boolean;
}

type NumberOf = (node: PageNode) => number | undefined;

export class SeenPage {
  readonly #seen = new Map<PageNode, SeenNode>();
  readonly #controls = new Map<string, PageNode>();
  readonly #labels = new Map<string, PageNode>();

  constructor(root: PageNode) {
    this.#see(root, {
      hidden: false,
      crossedOut: false,
      disabled: false,
      pointer: false,
      paintsText: false,
    });
  }

  get nodes(): readonly SeenNode[] {
    return [...this.#seen.values()];
  }

  isDisabled(node: PageNode) {
    return this.#seen.get(node)?.disabled === true;
  }

  textOf(root: PageNode) {
    return this.#textWithMarks(root, undefined);
  }

  textWithout(root: PageNode, left: ReadonlySet<PageNode>) {
    return this.#textWithMarks(root, undefined, left);
  }

  partsOf(root: PageNode, numberOf: NumberOf): readonly PagePart[] {
    return this.#textWithMarks(root, numberOf)
      .split(elementMark)
      .map((piece, index) => (index % 2 === 0 ? piece : Number(piece)))
      .filter((part) => part !== "");
  }

  #textWithMarks(
    root: PageNode,
    numberOf: NumberOf | undefined,
    left?: ReadonlySet<PageNode>
  ) {
    const pieces: string[] = [];
    this.#write(root, pieces, { numberOf, left });
    return pieces
      .join("")
      .replaceAll(`${unusableMark}${unusableMark}`, "")
      .replaceAll(/[^\S\n]+/gu, " ")
      .replaceAll(/ ?\n[ \n]*/gu, "\n")
      .trim();
  }

  controlOfLabel(label: PageNode): PageNode | undefined {
    const id = label.attributes.get("for");
    return id === undefined
      ? this.#controlInside(label)
      : this.#controls.get(id);
  }

  #controlInside(node: PageNode): PageNode | undefined {
    for (const child of node.children) {
      const control = controlNames.has(child.name)
        ? child
        : this.#controlInside(child);
      if (control !== undefined) {
        return control;
      }
    }
    return undefined;
  }

  labelOf(control: PageNode): PageNode | undefined {
    const id = control.attributes.get("id");
    const named = id === undefined ? undefined : this.#labels.get(id);
    if (named !== undefined) {
      return named;
    }
    let around = control.parent;
    while (around !== undefined && around.name !== "label") {
      around = around.parent;
    }
    return around;
  }

  ownKindOf(node: PageNode): ElementKind | undefined {
    const role = kindsOfRoles[node.attributes.get("role") ?? ""];
    switch (node.name) {
      case "input": {
        return (
          kindsOfInputTypes[node.attributes.get("type")?.toLowerCase() ?? ""] ??
          "field"
        );
      }
      case "textarea": {
        return "field";
      }
      case "select": {
        return "select";
      }
      case "button":
      case "summary": {
        return role ?? "button";
      }
      case "a": {
        return node.attributes.has("href") ? (role ?? "link") : role;
      }
      case "label": {
        const control = this.controlOfLabel(node);
        return control === undefined || this.isVisible(control)
          ? undefined
          : this.#toggleKindOf(control);
      }
      default: {
        return node.attributes.has("contenteditable") &&
          !attributeIs(node, "contenteditable", "false")
          ? "field"
          : role;
      }
    }
  }

  #toggleKindOf(control: PageNode) {
    const kind = this.ownKindOf(control);
    return kind === "checkbox" || kind === "radio" ? kind : undefined;
  }

  isVisible(node: PageNode) {
    return this.#seen.get(node)?.visible === true;
  }

  isFullyCrossedOut(node: PageNode) {
    return (
      this.#seen.get(node)?.crossedOut === true ||
      this.allTextIn(node, ({ crossedOut }) => crossedOut)
    );
  }

  allTextIn(node: PageNode, matches: (seen: SeenNode) => boolean) {
    const texts = this.#visibleTextsIn(node);
    return texts.length > 0 && texts.every((seen) => matches(seen));
  }

  #visibleTextsIn(node: PageNode): readonly SeenNode[] {
    const seen = this.#seen.get(node);
    if (node.isText) {
      return seen?.visible === true && node.layout?.text.trim() !== ""
        ? [seen]
        : [];
    }
    return node.children.flatMap((child) => this.#visibleTextsIn(child));
  }

  #see(
    node: PageNode,
    around: {
      readonly hidden: boolean;
      readonly crossedOut: boolean;
      readonly disabled: boolean;
      readonly pointer: boolean;
      readonly paintsText: boolean;
    }
  ) {
    const hidden = around.hidden || hidesItsContent(node);
    const crossedOut = around.crossedOut || isCrossedOut(node);
    const disabled = around.disabled || isDisabled(node);
    const paintsText = around.paintsText || paintsTextByBackground(node);
    this.#seen.set(node, {
      node,
      visible:
        !hidden && isPainted(node) && (paintsText || !isTransparentText(node)),
      crossedOut,
      disabled,
      pointerInherited: around.pointer,
    });
    this.#index(node);
    for (const child of node.children) {
      this.#see(child, {
        hidden,
        crossedOut,
        disabled,
        pointer: hasPointer(node),
        paintsText,
      });
    }
  }

  #index(node: PageNode) {
    const id = node.attributes.get("id");
    if (controlNames.has(node.name) && id !== undefined) {
      this.#controls.set(id, node);
    }
    const labelled = node.attributes.get("for");
    if (node.name === "label" && labelled !== undefined) {
      this.#labels.set(labelled, node);
    }
  }

  #write(
    node: PageNode,
    pieces: string[],
    options: {
      readonly numberOf: NumberOf | undefined;
      readonly left: ReadonlySet<PageNode> | undefined;
    }
  ) {
    if (options.left?.has(node) === true) {
      pieces.push("\n");
      return;
    }
    const seen = this.#seen.get(node);
    if (node.isText) {
      if (seen?.visible === true) {
        const text = (node.layout?.text ?? "")
          .replaceAll(unusableMark, "")
          .replaceAll(marks, "");
        pieces.push(
          (seen.crossedOut || seen.disabled) && text.trim() !== ""
            ? `${unusableMark}${text}${unusableMark}`
            : text
        );
      }
      return;
    }
    if (node.name === "br") {
      pieces.push("\n");
      return;
    }
    const number = options.numberOf?.(node);
    const mark = number === undefined ? "" : `${markStart}${number}${markEnd}`;
    if (controlNames.has(node.name)) {
      pieces.push(mark);
      return;
    }
    const display = node.layout?.styles.display ?? "inline";
    const gap = spacedDisplays.has(display) ? " " : "\n";
    const edge = inlineDisplays.has(display) ? "" : gap;
    pieces.push(edge, mark);
    for (const child of node.children) {
      this.#write(child, pieces, options);
    }
    pieces.push(edge);
  }
}
