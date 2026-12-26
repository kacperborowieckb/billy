import { Schema } from "effect";

import type { CdpConnection } from "./cdp-connection.ts";

const snapshotStyles = [
  "display",
  "visibility",
  "opacity",
  "overflow-x",
  "cursor",
  "text-decoration-line",
  "color",
  "background-clip",
] as const;

type StyleName = (typeof snapshotStyles)[number];

const Index = Schema.Array(Schema.Number);

const RareFlag = Schema.Struct({ index: Index });

const RareValue = Schema.Struct({ index: Index, value: Index });

const DocumentSnapshot = Schema.Struct({
  nodes: Schema.Struct({
    parentIndex: Index,
    nodeType: Index,
    nodeName: Index,
    nodeValue: Index,
    backendNodeId: Index,
    attributes: Schema.Array(Index),
    inputValue: RareValue,
    textValue: RareValue,
    inputChecked: RareFlag,
    optionSelected: RareFlag,
    isClickable: RareFlag,
    contentDocumentIndex: RareValue,
  }),
  layout: Schema.Struct({
    nodeIndex: Index,
    styles: Schema.Array(Index),
    bounds: Schema.Array(Schema.Array(Schema.Number)),
    text: Index,
  }),
});

const PageSnapshotSchema = Schema.Struct({
  strings: Schema.Array(Schema.String),
  documents: Schema.Array(DocumentSnapshot),
});

type PageSnapshot = typeof PageSnapshotSchema.Type;

type Rare = typeof RareValue.Type;

export interface NodeLayout {
  readonly styles: Readonly<Partial<Record<StyleName, string>>>;
  readonly width: number;
  readonly height: number;
  readonly right: number;
  readonly bottom: number;
  readonly text: string;
}

export interface PageNode {
  readonly name: string;
  readonly isText: boolean;
  readonly backendNodeId: number;
  readonly parent: PageNode | undefined;
  readonly children: PageNode[];
  readonly attributes: ReadonlyMap<string, string>;
  readonly value: string | undefined;
  readonly checked: boolean;
  readonly optionSelected: boolean;
  readonly listensToClicks: boolean;
  readonly source: string;
  readonly layout: NodeLayout | undefined;
}

const textNodeType = 3;

const decodeSnapshot = Schema.decodeUnknownSync(PageSnapshotSchema);

const attributesOf = (pairs: readonly number[], strings: readonly string[]) => {
  const attributes = new Map<string, string>();
  for (let index = 0; index < pairs.length; index += 2) {
    attributes.set(
      strings[pairs[index] ?? -1] ?? "",
      strings[pairs[index + 1] ?? -1] ?? ""
    );
  }
  return attributes;
};

const rareMapOf = ({ index, value }: Rare) =>
  new Map(index.map((node, position) => [node, value[position] ?? -1]));

const layoutsOf = (
  { layout }: typeof DocumentSnapshot.Type,
  strings: readonly string[]
) =>
  new Map(
    layout.nodeIndex.map((node, position): [number, NodeLayout] => {
      const [left = 0, top = 0, width = 0, height = 0] =
        layout.bounds[position] ?? [];
      const values = layout.styles[position] ?? [];
      return [
        node,
        {
          styles: Object.fromEntries(
            snapshotStyles.map((name, style) => [
              name,
              strings[values[style] ?? -1] ?? "",
            ])
          ),
          width,
          height,
          right: left + width,
          bottom: top + height,
          text: strings[layout.text[position] ?? -1] ?? "",
        },
      ];
    })
  );

const addDocument = (
  { strings, documents }: PageSnapshot,
  documentIndex: number,
  frame: PageNode | undefined
): PageNode | undefined => {
  const document = documents[documentIndex];
  if (document === undefined) {
    return;
  }
  const { nodes: source } = document;
  const layouts = layoutsOf(document, strings);
  const values = new Map([
    ...rareMapOf(source.inputValue),
    ...rareMapOf(source.textValue),
  ]);
  const frames = rareMapOf(source.contentDocumentIndex);
  const checked = new Set(source.inputChecked.index);
  const selected = new Set(source.optionSelected.index);
  const clickable = new Set(source.isClickable.index);
  const nodes: PageNode[] = [];
  for (const [index, parentIndex] of source.parentIndex.entries()) {
    const parent = nodes[parentIndex] ?? frame;
    const value = values.get(index);
    const node: PageNode = {
      name: (strings[source.nodeName[index] ?? -1] ?? "").toLowerCase(),
      isText: source.nodeType[index] === textNodeType,
      backendNodeId: source.backendNodeId[index] ?? -1,
      parent,
      children: [],
      attributes: attributesOf(source.attributes[index] ?? [], strings),
      value: value === undefined ? undefined : strings[value],
      checked: checked.has(index),
      optionSelected: selected.has(index),
      listensToClicks: clickable.has(index),
      source: strings[source.nodeValue[index] ?? -1] ?? "",
      layout: layouts.get(index),
    };
    nodes.push(node);
    parent?.children.push(node);
    const innerDocument = frames.get(index);
    if (innerDocument !== undefined) {
      addDocument({ strings, documents }, innerDocument, node);
    }
  }
  return nodes[0];
};

const pageTreeOf = (snapshot: unknown) =>
  addDocument(decodeSnapshot(snapshot), 0, undefined);

export const capturedTreeOf = async (
  connection: CdpConnection,
  sessionId: string
) =>
  pageTreeOf(
    await connection.send({
      method: "DOMSnapshot.captureSnapshot",
      params: { computedStyles: snapshotStyles },
      sessionId,
    })
  );
