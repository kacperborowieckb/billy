import { fakeNotionTools } from "./fake-notion-tools.ts";
import { fakePinsOf } from "./fake-profile-pins.ts";
import { notionCatalogEntry } from "./notion-profile-entry.ts";

export const pinnedToFakeNotion = await fakePinsOf(
  notionCatalogEntry,
  fakeNotionTools
);
