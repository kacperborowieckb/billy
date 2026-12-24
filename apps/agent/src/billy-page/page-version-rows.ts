import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { billyPageVersions } from "./billy-page-schema.ts";
import type { NewPageVersion } from "./billy-pages.ts";
import { encodeFrozenSources } from "./page-source.ts";
import { writePageValue } from "./page-update.ts";
import type { PageVersion } from "./page-update.ts";

export const writePageVersion = Effect.fnUntraced(function* writePageVersion(
  database: AgentStorage["Service"]["database"],
  { createdAt, ...page }: PageVersion & { readonly createdAt: string },
  {
    name,
    locale,
    layout,
    sources,
    trustLevel,
    readUntrustedFileText,
    sourceEventId,
    values,
  }: NewPageVersion
) {
  yield* database.insert(billyPageVersions).values({
    ...page,
    name,
    locale,
    layout,
    sources: encodeFrozenSources(sources),
    trustLevel,
    readUntrustedFileText,
    sourceEventId,
    createdAt,
  });
  yield* Effect.forEach(
    values,
    (value) => writePageValue(database, page, value),
    { discard: true }
  );
});
