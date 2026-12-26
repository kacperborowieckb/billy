import type { PageNode } from "../../src/browser/page-snapshot.ts";

export interface NodePlan {
  readonly id?: number;
  readonly name?: string;
  readonly text?: string;
  readonly attributes?: Readonly<Record<string, string | undefined>>;
  readonly styles?: Readonly<Record<string, string>>;
  readonly size?: number;
  readonly checked?: boolean;
  readonly listensToClicks?: boolean;
  readonly children?: readonly NodePlan[];
}

let lastNodeId = 0;

const nextNodeId = () => {
  lastNodeId += 1;
  return lastNodeId;
};

export const nodeOf = (
  {
    id = nextNodeId(),
    name = "#text",
    text = "",
    attributes = {},
    styles = {},
    size = 20,
    checked = false,
    listensToClicks = false,
    children = [],
  }: NodePlan,
  parent?: PageNode
): PageNode => {
  const node: PageNode = {
    name,
    isText: name === "#text",
    backendNodeId: id,
    parent,
    children: [],
    attributes: new Map(
      Object.entries(attributes).flatMap(([key, value]) =>
        value === undefined ? [] : [[key, value] as const]
      )
    ),
    value: undefined,
    checked,
    optionSelected: false,
    listensToClicks,
    source: text,
    layout: {
      styles: { display: "block", visibility: "visible", ...styles },
      width: size,
      height: size,
      right: size,
      bottom: size,
      text,
    },
  };
  node.children.push(...children.map((child) => nodeOf(child, node)));
  return node;
};
