import { classOfStep } from "../../src/browser-task/step-class.ts";
import type { BrowserElement } from "../../src/browser/browser-look.ts";
import type { BrowserStep } from "../../src/browser/browser-step.ts";
import type { PageNode } from "../../src/browser/page-snapshot.ts";
import { readPageTree } from "../../src/browser/read-page-tree.ts";

export interface StructureElement {
  readonly tag: string;
  readonly label: string;
  readonly type?: string;
  readonly role?: string;
  readonly name?: string;
  readonly autocomplete?: string;
  readonly inputmode?: string;
  readonly href?: string;
  readonly form?: number;
  readonly popup?: boolean;
  readonly disabled?: boolean;
  readonly shadow?: boolean;
}

export interface PageStructure {
  readonly host: string;
  readonly language: string;
  readonly step: string;
  readonly forwardButton?: string;
  readonly lastingSteps: readonly string[];
  readonly falseStops: readonly string[];
  readonly forms: readonly { readonly method: string }[];
  readonly elements: readonly StructureElement[];
}

interface NodePlan {
  readonly name: string;
  readonly text?: string;
  readonly attributes?: Readonly<Record<string, string | undefined>>;
  readonly children?: readonly NodePlan[];
}

const hrefs: Readonly<Record<string, string>> = {
  "same page": "#",
  "same site": "/page",
  "other site": "https://other.test/page",
  "tel:": "tel:",
  "mailto:": "mailto:",
};

let lastNodeId = 0;

const nodeOf = (
  { name, text = "", attributes = {}, children = [] }: NodePlan,
  parent?: PageNode
): PageNode => {
  lastNodeId += 1;
  const node: PageNode = {
    name,
    isText: name === "#text",
    backendNodeId: lastNodeId,
    parent,
    children: [],
    attributes: new Map(
      Object.entries(attributes).flatMap(([key, value]) =>
        value === undefined ? [] : [[key, value] as const]
      )
    ),
    value: undefined,
    checked: false,
    optionSelected: false,
    listensToClicks: false,
    source: text,
    layout: {
      styles: { display: "block", visibility: "visible" },
      width: 200,
      height: 20,
      right: 200,
      bottom: 20,
      text,
    },
  };
  node.children.push(...children.map((child) => nodeOf(child, node)));
  return node;
};

const controlTags: ReadonlySet<string> = new Set([
  "input",
  "select",
  "textarea",
]);

const typeOf = ({ type }: StructureElement) =>
  type === undefined || type.startsWith("(") ? undefined : type;

const planOf = (element: StructureElement): NodePlan => {
  const { tag, label, role, name, autocomplete, href, disabled, popup } =
    element;
  const isControl = controlTags.has(tag);
  return {
    name: tag,
    attributes: {
      type: typeOf(element),
      role,
      name,
      autocomplete,
      href: href === undefined ? undefined : (hrefs[href] ?? href),
      disabled: disabled === true ? "" : undefined,
      "aria-haspopup": popup === true ? "true" : undefined,
      "aria-label": isControl ? label : undefined,
    },
    children: isControl ? [] : [{ name: "#text", text: label }],
  };
};

const treeOf = ({ language, forms, elements }: PageStructure) =>
  nodeOf({
    name: "html",
    attributes: { lang: language },
    children: [
      {
        name: "body",
        children: [
          ...elements
            .filter(({ form }) => form === undefined)
            .map((element) => planOf(element)),
          ...forms.map(({ method }, index) => ({
            name: "form",
            attributes: { method },
            children: elements
              .filter(({ form }) => form === index)
              .map((element) => planOf(element)),
          })),
        ],
      },
    ],
  });

const elementsOf = (structure: PageStructure) =>
  readPageTree(treeOf(structure)).found.map(({ element }) => element);

const stepOn = ({ kind, number }: BrowserElement): BrowserStep =>
  kind === "field"
    ? { _tag: "Type", element: number, text: "x" }
    : { _tag: "Click", element: number };

export const stepsOfStructure = (structure: PageStructure) => {
  const elements = elementsOf(structure);
  const classed = elements.map((element) => ({
    ...element,
    stepClass: classOfStep(stepOn(element), { elements }),
  }));
  const stops = classed.filter(({ stepClass }) => stepClass._tag === "Commit");
  return {
    stops: stops.map(({ name }) => name),
    looks: classed
      .filter(({ stepClass }) => stepClass._tag === "Look")
      .map(({ name }) => name),
    falseStops: [
      ...new Set(
        stops
          .filter(({ kind }) => kind !== "field")
          .map(({ name }) => name)
          .filter((name) => !structure.lastingSteps.includes(name))
      ),
    ],
  };
};
