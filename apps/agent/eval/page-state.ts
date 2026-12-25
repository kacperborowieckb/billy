import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import { billyPageFiles } from "../src/billy-page/billy-page-schema.ts";
import { BillyPages } from "../src/billy-page/billy-pages.ts";
import type { ListedPage } from "../src/billy-page/billy-pages.ts";
import { pageDrawingOf } from "../src/billy-page/page-drawing-of.ts";
import { files } from "../src/file/file-schema.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { namedTimeZone } from "../src/time/time-zone.ts";
import type { ObservedPage } from "./eval-contract.ts";

const observedPage = Effect.fnUntraced(function* observedPage({
  pageId,
}: ListedPage) {
  const page = Option.getOrThrow(yield* (yield* BillyPages).byId(pageId));
  const { database } = yield* AgentStorage;
  const values = yield* (yield* BillyPages).lastValuesOf(page);
  const timeZone = (yield* (yield* OwnerPreferences).timeZone).pipe(
    Option.flatMap(namedTimeZone)
  );
  const copies = yield* database
    .select({ mediaType: files.mediaType, purpose: billyPageFiles.purpose })
    .from(billyPageFiles)
    .innerJoin(files, eq(files.fileId, billyPageFiles.fileId))
    .where(eq(billyPageFiles.pageId, page.pageId));
  const { layout, ...drawing } = pageDrawingOf(page, values, timeZone);
  return {
    version: page.version,
    trustLevel: page.trustLevel,
    layout,
    drawing,
    declaredSources: JSON.stringify(page.sources),
    copyMediaTypes: copies.flatMap(({ mediaType, purpose }) =>
      purpose === "copy" ? [mediaType] : []
    ),
  } satisfies ObservedPage;
});

export const observePages = Effect.gen(function* observePagesEffect() {
  const pages = yield* (yield* BillyPages).list;
  return yield* Effect.forEach(pages, observedPage);
});
