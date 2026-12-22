import { crossedOutMark, elementStatesOf } from "./browser-look.ts";
import type { BrowserElement, ElementKind } from "./browser-look.ts";
import {
  attributeIs,
  hasPointer,
  hidesItsContent,
  isCrossedOut,
  isDisabled,
  isPainted,
  isSelected,
  kindsOfInputTypes,
  kindsOfRoles,
  optionNameOf,
} from "./page-node-traits.ts";
import type { PageNode } from "./page-snapshot.ts";

const maxNameCharacters = 200;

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

interface SeenNode {
  readonly node: PageNode;
  readonly visible: boolean;
  readonly crossedOut: boolean;
  readonly disabled: boolean;
  readonly pointerInherited: boolean;
}

export interface FoundElement {
  readonly backendNodeId: number;
  readonly element: BrowserElement;
}

export interface PageContent {
  readonly text: string;
  readonly found: readonly FoundElement[];
}

class PageReading {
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

  content(root: PageNode): PageContent {
    return {
      text: this.textOf(root),
      found: this.#found().map(({ node, kind }, index) => ({
        backendNodeId: node.backendNodeId,
        element: this.#elementOf(node, { kind, number: index + 1 }),
      })),
    };
  }

  textOf(root: PageNode) {
    const pieces: string[] = [];
    this.#write(root, pieces);
    return pieces
      .join("")
      .replaceAll(`${crossedOutMark}${crossedOutMark}`, "")
      .replaceAll(/[^\S\n]+/gu, " ")
      .replaceAll(/ ?\n[ \n]*/gu, "\n")
      .trim();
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
        const { text = "" } = node.layout ?? {};
        pieces.push(
          seen.crossedOut && text.trim() !== ""
            ? `${crossedOutMark}${text}${crossedOutMark}`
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

  #controlOfLabel(label: PageNode): PageNode | undefined {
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

  #labelOf(control: PageNode): PageNode | undefined {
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

  #ownKindOf(node: PageNode): ElementKind | undefined {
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
        const control = this.#controlOfLabel(node);
        return control === undefined || this.#isVisible(control)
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
    const kind = this.#ownKindOf(control);
    return kind === "checkbox" || kind === "radio" ? kind : undefined;
  }

  #isVisible(node: PageNode) {
    return this.#seen.get(node)?.visible === true;
  }

  #found() {
    const found: { readonly node: PageNode; readonly kind: ElementKind }[] = [];
    const holders = new Set<PageNode>();
    for (const { node, pointerInherited } of [
      ...this.#seen.values(),
    ].toReversed()) {
      const kind = this.#isVisible(node)
        ? (this.#ownKindOf(node) ??
          this.#clickableKindOf(node, pointerInherited, holders))
        : undefined;
      if (kind !== undefined) {
        found.push({ node, kind });
      }
      if (
        node.parent !== undefined &&
        (kind !== undefined || holders.has(node))
      ) {
        holders.add(node.parent);
      }
    }
    return found.toReversed();
  }

  #clickableKindOf(
    node: PageNode,
    pointerInherited: boolean,
    holders: ReadonlySet<PageNode>
  ): ElementKind | undefined {
    const looksClickable =
      node.listensToClicks || (hasPointer(node) && !pointerInherited);
    const labelsControl =
      node.name === "label" && this.#controlOfLabel(node) !== undefined;
    return !node.isText &&
      looksClickable &&
      !labelsControl &&
      !holders.has(node) &&
      !this.#isInsideElement(node) &&
      this.textOf(node) !== ""
      ? "button"
      : undefined;
  }

  #isInsideElement(node: PageNode) {
    let around = node.parent;
    while (around !== undefined) {
      if (this.#ownKindOf(around) !== undefined || around.name === "label") {
        return true;
      }
      around = around.parent;
    }
    return false;
  }

  #elementOf(
    node: PageNode,
    { kind, number }: { readonly kind: ElementKind; readonly number: number }
  ): BrowserElement {
    const control =
      node.name === "label" ? (this.#controlOfLabel(node) ?? node) : node;
    const value = attributeIs(control, "type", "password")
      ? undefined
      : control.value;
    const showsValue = kind === "field" && value !== undefined && value !== "";
    return {
      number,
      kind,
      name: this.#nameOf(node),
      states: elementStatesOf({
        disabled:
          this.#seen.get(node)?.disabled === true ||
          this.#seen.get(control)?.disabled === true,
        crossedOut: this.#isFullyCrossedOut(node),
        selected: isSelected(control),
      }),
      ...(showsValue ? { value } : {}),
      ...(kind === "select" ? { options: this.#optionsOf(control) } : {}),
    };
  }

  #isFullyCrossedOut(node: PageNode) {
    const seen = this.#seen.get(node);
    if (seen?.crossedOut === true) {
      return true;
    }
    const texts = this.#visibleTextsIn(node);
    return texts.length > 0 && texts.every(({ crossedOut }) => crossedOut);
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

  #nameOf(node: PageNode) {
    const crossedOut = this.#isFullyCrossedOut(node);
    const shownText = this.textOf(node).replaceAll("\n", " ");
    const text = crossedOut
      ? shownText.replaceAll(crossedOutMark, "")
      : shownText;
    const label = this.#labelOf(node);
    const candidates = [
      node.attributes.get("aria-label"),
      text,
      label === undefined ? undefined : this.textOf(label),
      node.attributes.get("placeholder"),
      this.#pictureNameIn(node),
      node.attributes.get("title"),
      this.#ownKindOf(node) === "button" ? node.value : undefined,
      node.attributes.get("value"),
      node.attributes.get("name"),
    ];
    return (
      candidates.find((name) => name !== undefined && name.trim() !== "") ?? ""
    )
      .trim()
      .slice(0, maxNameCharacters);
  }

  #pictureNameIn(node: PageNode): string | undefined {
    const own =
      node.name === "img"
        ? node.attributes.get("alt")
        : node.attributes.get("aria-label");
    if (own !== undefined && own !== "") {
      return own;
    }
    for (const child of node.children) {
      const name = this.#pictureNameIn(child);
      if (name !== undefined) {
        return name;
      }
    }
    return undefined;
  }

  #optionsOf(select: PageNode): NonNullable<BrowserElement["options"]> {
    return select.children.flatMap((child) =>
      child.name === "option"
        ? [
            {
              name: optionNameOf(child),
              states: elementStatesOf({
                disabled: this.#seen.get(child)?.disabled === true,
                crossedOut: false,
                selected: child.optionSelected,
              }),
            },
          ]
        : this.#optionsOf(child)
    );
  }
}

export const readPageTree = (root: PageNode | undefined): PageContent =>
  root === undefined
    ? { text: "", found: [] }
    : new PageReading(root).content(root);
