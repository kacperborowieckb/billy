import type { SourceData } from "../page-drawing.ts";

export type Scope = Readonly<Record<string, SourceData>>;

export type Lookup =
  | { readonly found: true; readonly data: SourceData }
  | { readonly found: false };

const missing: Lookup = { found: false };

const stepInto = (data: SourceData, name: string): Lookup => {
  if (data === null) {
    return { found: true, data: null };
  }
  if (typeof data !== "object" || !Object.hasOwn(data, name)) {
    return missing;
  }
  const next = (data as Readonly<Record<string, SourceData>>)[name];
  return next === undefined ? missing : { found: true, data: next };
};

export const lookUp = (scope: Scope, path: string): Lookup => {
  let current: Lookup = { found: true, data: scope };
  for (const name of path.trim().split(".")) {
    if (!current.found) {
      return missing;
    }
    current = stepInto(current.data, name);
  }
  return current;
};
