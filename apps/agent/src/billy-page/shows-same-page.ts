import { Equal } from "effect";

import type { BillyPagesCall } from "./billy-pages-input.ts";
import type { StoredPage } from "./billy-pages.ts";
import { shownDeclarationOf } from "./page-source.ts";
import type { ChangedSource, FrozenSource } from "./page-source.ts";

type AskedParts = Pick<
  BillyPagesCall,
  "layout" | "locale" | "name" | "sources"
>;

const isSameSource = (stored: FrozenSource, asked: ChangedSource) =>
  asked.kind === "kept"
    ? (asked.leaveOut ?? []).length === 0
    : Equal.equals(shownDeclarationOf(stored), asked);

const namesInLayout = (layout: string) => new Set(layout.match(/\w+/gu));

const showSameSources = (
  { sources: stored, layout }: Pick<StoredPage, "layout" | "sources">,
  asked: readonly ChangedSource[]
) => {
  const askedByName = new Map(asked.map((source) => [source.name, source]));
  const storedNames = new Set(stored.map(({ name }) => name));
  const usedNames = namesInLayout(layout);
  return (
    stored.every((source) => {
      const same = askedByName.get(source.name);
      return same !== undefined && isSameSource(source, same);
    }) &&
    asked.every(({ name }) => storedNames.has(name) || !usedNames.has(name))
  );
};

export const showsSamePage = (
  page: Pick<StoredPage, "layout" | "locale" | "name" | "sources">,
  { name, locale, layout, sources }: AskedParts
) =>
  (name ?? page.name) === page.name &&
  (locale ?? page.locale) === page.locale &&
  (layout ?? page.layout).trim() === page.layout.trim() &&
  (sources === undefined || showSameSources(page, sources));
