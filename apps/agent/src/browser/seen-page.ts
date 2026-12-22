import { unusableMark } from "./browser-look.ts";
import type { ElementKind } from "./browser-look.ts";
import {
  attributeIs,
  hasPointer,
  hidesItsContent,
  isCrossedOut,
  isDisabled,
  isPainted,
  kindsOfInputTypes,
  kindsOfRoles,
} from "./page-node-traits.ts";
import type { PageNode } from "./page-snapshot.ts";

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
    });
  }

  get nodes(): readonly SeenNode[] {
    return [...this.#seen.values()];
  }

  isDisabled(node: PageNode) {
    return this.#seen.get(node)?.disabled === true;
  }

  textOf(root: PageNode) {
    const pieces: string[] = [];
    this.#write(root, pieces);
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
    }
  ) {
    const hidden = around.hidden || hidesItsContent(node);
    const crossedOut = around.crossedOut || isCrossedOut(node);
    const disabled = around.disabled || isDisabled(node);
    this.#seen.set(node, {
      node,
      visible: !hidden && isPainted(node),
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

  #write(node: PageNode, pieces: string[]) {
    const seen = this.#seen.get(node);
    if (node.isText) {
      if (seen?.visible === true) {
        const text = (node.layout?.text ?? "").replaceAll(unusableMark, "");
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
    if (controlNames.has(node.name)) {
      return;
    }
    const display = node.layout?.styles.display ?? "inline";
    const gap = spacedDisplays.has(display) ? " " : "\n";
    const edge = inlineDisplays.has(display) ? "" : gap;
    pieces.push(edge);
    for (const child of node.children) {
      this.#write(child, pieces);
    }
    pieces.push(edge);
  }
}
