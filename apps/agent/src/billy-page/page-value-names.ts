import type { SourceData } from "@repo/billy-page/drawing";

import type { PageValue } from "./page-value.ts";

const maxDepth = 3;

const namesIn = (
  name: string,
  data: SourceData,
  depth: number
): readonly string[] => {
  if (Array.isArray(data)) {
    const [first] = data;
    const fields =
      typeof first === "object" && first !== null && !Array.isArray(first)
        ? ` with ${Object.keys(first).join(", ")}`
        : "";
    return [`${name} (a list${fields})`];
  }
  if (typeof data !== "object" || data === null || depth === 0) {
    return [name];
  }
  return Object.entries(data).flatMap(([key, value]) =>
    namesIn(`${name}.${key}`, value, depth - 1)
  );
};

export const valueNamesOf = (values: readonly PageValue[]) =>
  values.flatMap(({ source, data }) => namesIn(source, data, maxDepth));
