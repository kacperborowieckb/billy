import { and, eq, isNull } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { billyPages, billyPageVersions } from "./billy-page-schema.ts";
import type {
  NewPageVersion,
  ReadPageVersion,
  StoredPage,
} from "./billy-pages.ts";
import type { PageVersion } from "./page-update.ts";
import type { PageValue } from "./page-value.ts";
import { writePageVersion } from "./page-version-rows.ts";

type Database = AgentStorage["Service"]["database"];

export interface PageChange extends PageVersion {
  readonly earlierVersion: number;
}

export interface PageDelete {
  readonly pageId: string;
  readonly deletedAt: string;
}

export interface PageBeforeChange extends ReadPageVersion {
  readonly results: readonly Pick<PageValue, "readAt" | "source">[];
}

interface PageReads<Failure> {
  readonly lastValuesOf: (
    page: PageVersion
  ) => Effect.Effect<readonly PageValue[], Failure>;
  readonly byId: (
    pageId: string
  ) => Effect.Effect<Option.Option<StoredPage>, Failure>;
  readonly isUnchanged: (
    page: ReadPageVersion
  ) => Effect.Effect<boolean, Failure>;
}

type RecordUndo<Change> = (change: Change) => Effect.Effect<void>;

const now = Effect.map(DateTime.now, DateTime.formatIso);

export const pageChangesOf = <Failure>(
  database: Database,
  { byId, isUnchanged, lastValuesOf }: PageReads<Failure>
) => {
  const pageRowOf = (pageId: string) =>
    database
      .select()
      .from(billyPages)
      .where(eq(billyPages.pageId, pageId))
      .pipe(Effect.map(([row]) => row));

  const resultsAreStillLast = ({ results, ...page }: PageBeforeChange) =>
    lastValuesOf(page).pipe(
      Effect.map((values) =>
        results.every(({ source, readAt }) =>
          values.some(
            (value) => value.source === source && value.readAt === readAt
          )
        )
      )
    );

  const change = (
    read: PageBeforeChange,
    made: NewPageVersion,
    recordUndo: RecordUndo<PageChange>
  ) =>
    database.transaction(() =>
      Effect.gen(function* changeEffect() {
        const row = yield* pageRowOf(read.pageId);
        if (
          row === undefined ||
          !(yield* isUnchanged(read)) ||
          !(yield* resultsAreStillLast(read))
        ) {
          return Option.none<ReadPageVersion>();
        }
        const page: PageVersion = {
          pageId: read.pageId,
          version: row.lastVersion + 1,
        };
        yield* writePageVersion(
          database,
          { ...page, createdAt: yield* now },
          made
        );
        yield* database
          .update(billyPages)
          .set({ version: page.version, lastVersion: page.version })
          .where(eq(billyPages.pageId, page.pageId));
        yield* recordUndo({ ...page, earlierVersion: read.version });
        return Option.some({ ...page, forgetCount: read.forgetCount });
      })
    );

  const isUnchangedSinceChange = Effect.fnUntraced(
    function* isUnchangedSinceChange({
      pageId,
      version,
      earlierVersion,
    }: PageChange) {
      const page = yield* byId(pageId);
      if (!Option.exists(page, (current) => current.version === version)) {
        return false;
      }
      const earlier = yield* database
        .select({ version: billyPageVersions.version })
        .from(billyPageVersions)
        .where(
          and(
            eq(billyPageVersions.pageId, pageId),
            eq(billyPageVersions.version, earlierVersion),
            isNull(billyPageVersions.undoneAt)
          )
        );
      return earlier.length > 0;
    }
  );

  const undoChangeIfUnchanged = (undone: PageChange) =>
    database.transaction(() =>
      Effect.gen(function* undoChangeEffect() {
        if (!(yield* isUnchangedSinceChange(undone))) {
          return false;
        }
        const { pageId, version, earlierVersion } = undone;
        yield* database
          .update(billyPageVersions)
          .set({ undoneAt: yield* now })
          .where(
            and(
              eq(billyPageVersions.pageId, pageId),
              eq(billyPageVersions.version, version)
            )
          );
        yield* database
          .update(billyPages)
          .set({ version: earlierVersion })
          .where(eq(billyPages.pageId, pageId));
        return true;
      })
    );

  const deletePage = (pageId: string, recordUndo: RecordUndo<PageDelete>) =>
    database.transaction(() =>
      Effect.gen(function* deletePageEffect() {
        const deletedAt = yield* now;
        const deleted = yield* database
          .update(billyPages)
          .set({ deletedAt })
          .where(
            and(eq(billyPages.pageId, pageId), isNull(billyPages.deletedAt))
          )
          .returning({ pageId: billyPages.pageId });
        if (deleted.length === 0) {
          return false;
        }
        yield* recordUndo({ pageId, deletedAt });
        return true;
      })
    );

  const isUnchangedSinceDelete = ({ pageId, deletedAt }: PageDelete) =>
    Effect.map(pageRowOf(pageId), (row) => row?.deletedAt === deletedAt);

  const putBackIfDeleted = ({ pageId, deletedAt }: PageDelete) =>
    database
      .update(billyPages)
      .set({ deletedAt: null })
      .where(
        and(eq(billyPages.pageId, pageId), eq(billyPages.deletedAt, deletedAt))
      )
      .returning({ pageId: billyPages.pageId })
      .pipe(Effect.map((restored) => restored.length > 0));

  const currentNameOf = (pageId: string) =>
    database
      .select({
        name: billyPageVersions.name,
        trustLevel: billyPageVersions.trustLevel,
      })
      .from(billyPages)
      .innerJoin(
        billyPageVersions,
        and(
          eq(billyPageVersions.pageId, billyPages.pageId),
          eq(billyPageVersions.version, billyPages.version)
        )
      )
      .where(eq(billyPages.pageId, pageId))
      .pipe(Effect.map(([found]) => Option.fromUndefinedOr(found)));

  return {
    change,
    isUnchangedSinceChange,
    undoChangeIfUnchanged,
    deletePage,
    isUnchangedSinceDelete,
    putBackIfDeleted,
    currentNameOf,
  };
};
