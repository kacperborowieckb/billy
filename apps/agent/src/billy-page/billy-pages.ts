import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import type { RunTaint } from "../code-mode/script-taint.ts";
import { Files } from "../file/files.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  billyPageFiles,
  billyPages,
  billyPageValues,
  billyPageVersions,
} from "./billy-page-schema.ts";
import { firstPageVersion } from "./billy-page-values.ts";
import { pageChangesOf } from "./page-changes.ts";
import { pageFilesOf } from "./page-files.ts";
import { connectionsReadBy, decodeFrozenSources } from "./page-source.ts";
import type { FrozenSource } from "./page-source.ts";
import { writePageValue } from "./page-update.ts";
import type { PageVersion } from "./page-update.ts";
import { decodeTextList, pageValueOf } from "./page-value.ts";
import type { PageValue } from "./page-value.ts";
import { writePageVersion } from "./page-version-rows.ts";

export interface PageContent {
  readonly name: string;
  readonly locale: string;
  readonly layout: string;
  readonly sources: readonly FrozenSource[];
}

export interface StoredPage extends PageContent, RunTaint {
  readonly pageId: string;
  readonly version: number;
  readonly createdAt: string;
  readonly changedAt: string;
  readonly lastOpenedAt: string | undefined;
  readonly forgetCount: number;
}

export interface ListedPage extends RunTaint {
  readonly pageId: string;
  readonly name: string;
  readonly version: number;
  readonly changedAt: string;
  readonly lastOpenedAt: string | null;
  readonly lastUsedAt: string;
}

export interface NewPageVersion extends PageContent, RunTaint {
  readonly sourceEventId: string;
  readonly values: readonly PageValue[];
}

export type ReadPageVersion = PageVersion & Pick<StoredPage, "forgetCount">;

export interface NewPage extends NewPageVersion {
  readonly cardEventId: string;
}

const pageOf = ({
  page,
  made,
}: {
  readonly page: typeof billyPages.$inferSelect;
  readonly made: typeof billyPageVersions.$inferSelect;
}): StoredPage => ({
  pageId: page.pageId,
  version: page.version,
  name: made.name,
  locale: made.locale,
  layout: made.layout,
  sources: decodeFrozenSources(made.sources),
  trustLevel: made.trustLevel,
  readUntrustedFileText: made.readUntrustedFileText,
  createdAt: page.createdAt,
  changedAt: made.createdAt,
  lastOpenedAt: page.lastOpenedAt ?? undefined,
  forgetCount: page.forgetCount,
});

const isCurrentVersion = and(
  eq(billyPageVersions.pageId, billyPages.pageId),
  eq(billyPageVersions.version, billyPages.version),
  isNull(billyPages.deletedAt)
);

const isCardRequestOf = (eventId: string) =>
  and(eq(billyPages.cardEventId, eventId), isNull(billyPages.deletedAt));

const lastUsedAt = sql<string>`max(coalesce(${billyPages.lastOpenedAt}, ''), ${billyPageVersions.createdAt})`;

const makeBillyPages = (ownerId: OwnerId) =>
  Effect.gen(function* makeBillyPagesEffect() {
    const { database } = yield* AgentStorage;
    const files = yield* Files;

    const currentPages = () =>
      database
        .select({ page: billyPages, made: billyPageVersions })
        .from(billyPages)
        .innerJoin(billyPageVersions, isCurrentVersion);

    const byId = (pageId: string) =>
      currentPages()
        .where(eq(billyPages.pageId, pageId))
        .pipe(
          Effect.map(([row]) =>
            Option.fromUndefinedOr(row).pipe(Option.map(pageOf))
          )
        );

    const list = database
      .select({
        pageId: billyPages.pageId,
        name: billyPageVersions.name,
        version: billyPages.version,
        trustLevel: billyPageVersions.trustLevel,
        readUntrustedFileText: billyPageVersions.readUntrustedFileText,
        changedAt: billyPageVersions.createdAt,
        lastOpenedAt: billyPages.lastOpenedAt,
        lastUsedAt,
      })
      .from(billyPages)
      .innerJoin(billyPageVersions, isCurrentVersion)
      .orderBy(desc(lastUsedAt), desc(billyPages.pageId));

    const store = ({ cardEventId, ...made }: NewPage) =>
      database.transaction(() =>
        Effect.gen(function* storeEffect() {
          const page: PageVersion = {
            pageId: crypto.randomUUID(),
            version: firstPageVersion,
          };
          const createdAt = DateTime.formatIso(yield* DateTime.now);
          yield* database.insert(billyPages).values({
            ...page,
            ownerId,
            createdAt,
            cardEventId,
          });
          yield* writePageVersion(database, { ...page, createdAt }, made);
          return { ...page, forgetCount: 0 } satisfies ReadPageVersion;
        })
      );

    const isUnchanged = ({ pageId, version, forgetCount }: ReadPageVersion) =>
      byId(pageId).pipe(
        Effect.map(
          Option.exists(
            (now) => now.version === version && now.forgetCount === forgetCount
          )
        )
      );

    const lastValuesOf = ({ pageId, version }: PageVersion) =>
      database
        .select()
        .from(billyPageValues)
        .where(
          and(
            eq(billyPageValues.pageId, pageId),
            eq(billyPageValues.version, version)
          )
        )
        .pipe(Effect.map((rows) => rows.map(pageValueOf)));

    const ownAccountsBehind = Effect.fnUntraced(function* ownAccountsBehind(
      pageIds: readonly string[]
    ) {
      const made = yield* database
        .select({ sources: billyPageVersions.sources })
        .from(billyPages)
        .innerJoin(billyPageVersions, isCurrentVersion)
        .where(inArray(billyPages.pageId, pageIds));
      const values = yield* database
        .selectDistinct({ ownAccounts: billyPageValues.ownAccounts })
        .from(billyPageValues)
        .where(inArray(billyPageValues.pageId, pageIds));
      return [
        ...connectionsReadBy(
          made.flatMap(({ sources }) => decodeFrozenSources(sources))
        ),
        ...values.flatMap(({ ownAccounts }) => decodeTextList(ownAccounts)),
      ];
    });

    const keepValue = (read: StoredPage, value: PageValue) =>
      database.transaction(() =>
        Effect.gen(function* keepValueEffect() {
          const isSamePage = yield* isUnchanged(read);
          if (isSamePage) {
            yield* writePageValue(database, read, value);
          }
          return isSamePage;
        })
      );

    const markOpened = Effect.fnUntraced(function* markOpened(pageId: string) {
      yield* database
        .update(billyPages)
        .set({ lastOpenedAt: DateTime.formatIso(yield* DateTime.now) })
        .where(eq(billyPages.pageId, pageId));
    });

    const pageFiles = pageFilesOf({ database, files, isUnchanged });

    const cardPictureOf = Effect.fnUntraced(function* cardPictureOf({
      pageId,
      version,
    }: PageVersion) {
      const [linked] = yield* database
        .select({ fileId: billyPageFiles.fileId })
        .from(billyPageFiles)
        .where(
          and(
            eq(billyPageFiles.pageId, pageId),
            eq(billyPageFiles.version, version),
            eq(billyPageFiles.purpose, "card")
          )
        )
        .orderBy(desc(billyPageFiles.createdAt))
        .limit(1);
      return linked === undefined
        ? Option.none()
        : yield* files.byId(linked.fileId);
    });

    const requestCard = (pageId: string, eventId: string) =>
      database
        .update(billyPages)
        .set({ cardEventId: eventId })
        .where(eq(billyPages.pageId, pageId))
        .pipe(Effect.asVoid);

    const requestCardWithin = (
      pageId: string,
      eventId: string,
      maxCards: number
    ) =>
      database
        .update(billyPages)
        .set({ cardEventId: eventId })
        .where(
          and(
            eq(billyPages.pageId, pageId),
            or(
              eq(billyPages.cardEventId, eventId),
              lt(
                database.$count(billyPages, isCardRequestOf(eventId)),
                maxCards
              )
            )
          )
        )
        .returning({ pageId: billyPages.pageId })
        .pipe(Effect.map((requested) => requested.length > 0));

    const cardRequestsOf = (eventId: string) =>
      database
        .select({ pageId: billyPages.pageId })
        .from(billyPages)
        .where(isCardRequestOf(eventId))
        .orderBy(billyPages.createdAt, billyPages.pageId)
        .pipe(Effect.map((rows) => rows.map(({ pageId }) => pageId)));

    const takeCardRequests = (eventId: string) =>
      database.transaction(() =>
        Effect.gen(function* takeCardRequestsEffect() {
          const rows = yield* currentPages()
            .where(eq(billyPages.cardEventId, eventId))
            .orderBy(billyPages.createdAt, billyPages.pageId);
          yield* database
            .update(billyPages)
            .set({ cardEventId: null })
            .where(eq(billyPages.cardEventId, eventId));
          return rows.map(pageOf);
        })
      );

    return {
      byId,
      list,
      store,
      ...pageChangesOf(database, { byId, isUnchanged, lastValuesOf }),
      lastValuesOf,
      ownAccountsBehind,
      keepValue,
      markOpened,
      ...pageFiles,
      cardPictureOf,
      requestCard,
      requestCardWithin,
      cardRequestsOf,
      takeCardRequests,
    };
  });

export class BillyPages extends Context.Service<
  BillyPages,
  Effect.Success<ReturnType<typeof makeBillyPages>>
>()("BillyPages") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(BillyPages, makeBillyPages(ownerId));
}
