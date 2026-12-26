import { unusableMark, elementStatesOf } from "./browser-look.ts";
import type { BrowserElement, ElementKind, PagePart } from "./browser-look.ts";
import { PageControls } from "./page-controls.ts";
import { hasPointer, isSelected, optionNameOf } from "./page-node-traits.ts";
import { PagePersonalData } from "./page-personal-data.ts";
import type { PageNode } from "./page-snapshot.ts";
import { SeenPage } from "./seen-page.ts";
import { tapReasonOf } from "./tap-reason.ts";

export type FormFrames = ReadonlyMap<number, string>;

const maxNameCharacters = 200;

export interface FoundElement {
  readonly backendNodeId: number;
  readonly element: BrowserElement;
  readonly formAddress?: string;
}

export const frameNameOf = (address: string) =>
  `The form in a frame of ${URL.parse(address)?.host ?? "another site"}`;

export interface PageContent {
  readonly text: string;
  readonly parts: readonly PagePart[];
  readonly found: readonly FoundElement[];
  readonly isInside: (backendNodeId: number, holderId: number) => boolean;
  readonly elementHolding: (backendNodeId: number) => FoundElement | null;
  readonly elementsCovering: (
    backendNodeId: number,
    coveredId: number
  ) => readonly BrowserElement[];
}

const isWithin = (node: PageNode, holder: PageNode) => {
  let around: PageNode | undefined = node;
  while (around !== undefined && around !== holder) {
    around = around.parent;
  }
  return around === holder;
};

class PageReading {
  readonly #page: SeenPage;
  readonly #personalData: PagePersonalData;

  readonly #formFrames: FormFrames;

  constructor(root: PageNode, formFrames: FormFrames) {
    this.#page = new SeenPage(root);
    this.#personalData = new PagePersonalData(this.#page);
    this.#formFrames = formFrames;
  }

  content(root: PageNode): PageContent {
    const controls = new PageControls(this.#page, this.#personalData);
    const found = new Map(
      this.#found().map(({ node, kind }, index): [PageNode, FoundElement] => [
        node,
        this.#formFrameAs(node, index + 1) ?? {
          backendNodeId: node.backendNodeId,
          element: this.#elementOf(node, controls, {
            kind,
            number: index + 1,
          }),
        },
      ])
    );
    return {
      text: this.#page.textOf(root),
      parts: this.#page.partsOf(
        root,
        (node) => found.get(node)?.element.number
      ),
      found: [...found.values()],
      isInside: (backendNodeId, holderId) =>
        this.#nodeAround(
          backendNodeId,
          (node) => node.backendNodeId === holderId
        ) !== undefined,
      elementHolding: (backendNodeId) => {
        const node = this.#nodeAround(backendNodeId, (around) =>
          found.has(around)
        );
        return (node === undefined ? undefined : found.get(node)) ?? null;
      },
      elementsCovering: (backendNodeId, coveredId) => {
        const cover = this.#coverOf(backendNodeId, coveredId);
        return cover === undefined
          ? []
          : [...found]
              .filter(([node]) => isWithin(node, cover))
              .map(([, { element }]) => element);
      },
    };
  }

  #formFrameAs(
    { backendNodeId }: PageNode,
    number: number
  ): FoundElement | undefined {
    const formAddress = this.#formFrames.get(backendNodeId);
    return formAddress === undefined
      ? undefined
      : {
          backendNodeId,
          formAddress,
          element: {
            number,
            kind: "link",
            name: frameNameOf(formAddress),
            states: elementStatesOf({
              disabled: false,
              crossedOut: false,
              selected: false,
            }),
          },
        };
  }

  #coverOf(backendNodeId: number, coveredId: number) {
    const holdsCovered = new Set(this.#nodesAround(coveredId));
    return this.#nodesAround(backendNodeId).findLast(
      (node) => !holdsCovered.has(node)
    );
  }

  #nodesAround(backendNodeId: number) {
    const around: PageNode[] = [];
    this.#nodeAround(backendNodeId, (node) => {
      around.push(node);
      return false;
    });
    return around;
  }

  #nodeAround(backendNodeId: number, matches: (node: PageNode) => boolean) {
    let node = this.#page.nodes.find(
      (candidate) => candidate.node.backendNodeId === backendNodeId
    )?.node;
    while (node !== undefined && !matches(node)) {
      node = node.parent;
    }
    return node;
  }

  #found() {
    const found: { readonly node: PageNode; readonly kind: ElementKind }[] = [];
    const holders = new Set<PageNode>();
    for (const { node, pointerInherited } of this.#page.nodes.toReversed()) {
      const kind = this.#page.isVisible(node)
        ? (this.#page.ownKindOf(node) ??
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
    if (this.#formFrames.has(node.backendNodeId)) {
      return "link";
    }
    const looksClickable =
      node.listensToClicks || (hasPointer(node) && !pointerInherited);
    const labelsControl =
      node.name === "label" && this.#page.controlOfLabel(node) !== undefined;
    return !node.isText &&
      looksClickable &&
      !labelsControl &&
      !holders.has(node) &&
      !this.#isInsideElement(node) &&
      this.#page.textOf(node) !== ""
      ? "button"
      : undefined;
  }

  #isInsideElement(node: PageNode) {
    let around = node.parent;
    while (around !== undefined) {
      if (
        this.#page.ownKindOf(around) !== undefined ||
        around.name === "label"
      ) {
        return true;
      }
      around = around.parent;
    }
    return false;
  }

  #elementOf(
    node: PageNode,
    controls: PageControls,
    { kind, number }: { readonly kind: ElementKind; readonly number: number }
  ): BrowserElement {
    const control =
      node.name === "label" ? (this.#page.controlOfLabel(node) ?? node) : node;
    const asksFor = this.#personalData.askedBy(control);
    const name = this.#nameOf(node);
    const tapReason = tapReasonOf(controls.traitsOf(node, { kind, name }));
    const value = asksFor === "password" ? undefined : control.value;
    const showsValue = kind === "field" && value !== undefined && value !== "";
    return {
      number,
      kind,
      name,
      states: elementStatesOf({
        disabled: this.#page.isDisabled(node) || this.#page.isDisabled(control),
        crossedOut:
          this.#page.isFullyCrossedOut(node) ||
          this.#isNamedByCrossedOutLabel(node),
        selected: isSelected(control),
      }),
      ...(showsValue ? { value } : {}),
      ...(kind === "select" ? { options: this.#optionsOf(control) } : {}),
      ...(asksFor === undefined ? {} : { asksFor }),
      ...(tapReason === undefined ? {} : { tapReason }),
    };
  }

  #isNamedByCrossedOutLabel(node: PageNode) {
    const label = this.#page.labelOf(node);
    return label !== undefined && this.#page.isFullyCrossedOut(label);
  }

  #shownTextOf(node: PageNode) {
    const isUnusable = this.#page.allTextIn(
      node,
      ({ crossedOut, disabled }) => crossedOut || disabled
    );
    const text = this.#page.textOf(node).replaceAll("\n", " ");
    return isUnusable ? text.replaceAll(unusableMark, "") : text;
  }

  #nameOf(node: PageNode) {
    const label = this.#page.labelOf(node);
    const candidates = [
      node.attributes.get("aria-label"),
      this.#shownTextOf(node),
      label === undefined ? undefined : this.#shownTextOf(label),
      node.attributes.get("placeholder"),
      this.#pictureNameIn(node),
      node.attributes.get("title"),
      this.#page.ownKindOf(node) === "button" ? node.value : undefined,
      this.#personalData.askedBy(node) === "password"
        ? undefined
        : node.attributes.get("value"),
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
                disabled: this.#page.isDisabled(child),
                crossedOut: false,
                selected: child.optionSelected,
              }),
            },
          ]
        : this.#optionsOf(child)
    );
  }
}

export const readPageTree = (
  root: PageNode | undefined,
  formFrames: FormFrames = new Map()
): PageContent =>
  root === undefined
    ? {
        text: "",
        parts: [],
        found: [],
        isInside: () => false,
        elementHolding: () => null,
        elementsCovering: () => [],
      }
    : new PageReading(root, formFrames).content(root);
