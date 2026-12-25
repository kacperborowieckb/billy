import type { SourceData } from "@repo/billy-page/drawing";

import type { PageValue } from "./page-value.ts";

const maxDepth = 3;

const isObject = (
  data: SourceData | undefined
): data is Readonly<Record<string, SourceData>> =>
  typeof data === "object" && data !== null && !Array.isArray(data);

const fieldsOfItem = (item: Readonly<Record<string, SourceData>>) =>
  Object.entries(item).flatMap(([field, value]) =>
    isObject(value)
      ? Object.keys(value).map((part) => `${field}.${part}`)
      : [field]
  );

const namesIn = (
  name: string,
  data: SourceData,
  depth: number
): readonly string[] => {
  if (Array.isArray(data)) {
    const [first] = data;
    const fields = isObject(first)
      ? ` with ${fieldsOfItem(first).join(", ")}`
      : "";
    return [`${name} (a list${fields})`];
  }
  if (!isObject(data) || depth === 0) {
    return [name];
  }
  return Object.entries(data).flatMap(([key, value]) =>
    namesIn(`${name}.${key}`, value, depth - 1)
  );
};

export const valueNamesOf = (values: readonly PageValue[]) =>
  values.flatMap(({ source, data }) => namesIn(source, data, maxDepth));
