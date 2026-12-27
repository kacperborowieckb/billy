import type { PageNode } from "./page-snapshot.ts";

const iconWords =
  /arrow|chevron|caret|next|prev(?:ious)?|right|left|forward|back|close|search|menu|plus|minus|calendar|clock|down|up/giu;

const pictureNames: ReadonlySet<string> = new Set(["svg", "img", "i", "use"]);

const describingAttributes = [
  "class",
  "data-icon",
  "href",
  "xlink:href",
  "src",
];

const partsOf = (node: PageNode): readonly PageNode[] => [
  node,
  ...node.children.flatMap(partsOf),
];

const titleIn = (parts: readonly PageNode[]) =>
  parts
    .find(({ name }) => name === "title")
    ?.children.map(({ source }) => source)
    .join("")
    .trim();

const wordsOf = ({ attributes }: PageNode) =>
  describingAttributes.flatMap((name) =>
    [
      ...(attributes.get(name)?.split("/").at(-1) ?? "").matchAll(iconWords),
    ].map(([word]) => word.toLowerCase())
  );

export const iconNameOf = (node: PageNode): string | undefined => {
  const parts = partsOf(node);
  if (!parts.some(({ name }) => pictureNames.has(name))) {
    return undefined;
  }
  const title = titleIn(parts);
  if (title !== undefined && title !== "") {
    return title;
  }
  return ["icon", ...new Set(parts.flatMap(wordsOf))].join(" ");
};
