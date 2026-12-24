import { and, desc, eq, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import type { RunTaint } from "../code-mode/script-taint.ts";
import { Files } from "../file/files.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  billyPageFiles,
  billyPages,
  billyPageValues,
  billyPageVersions,
} from "./billy-page-schema.ts";
import { firstPageVersion, pagePictureMediaType } from "./billy-page-values.ts";
import { decodeDeclaredSources, encodeDeclaredSources } from "./page-source.ts";
import type { DeclaredSource } from "./page-source.ts";
import type { ReadSource } from "./read-page-source.ts";

export interface PageContent {
  readonly name: string;
  readonly locale: string;
  readonly layout: string;
  readonly sources: readonly DeclaredSource[];
}

export interface StoredPage extends PageContent, RunTaint {
  readonly pageId: string;
  readonly version: number;
  readonly createdAt: string;
  readonly changedAt: string;
  readonly lastOpenedAt: string | undefined;
  readonly forgetCount: number;
}

export interface PageValue extends Omit<ReadSource, "_tag"> {
  readonly source: string;
}

export interface NewPage extends PageContent, RunTaint {
  readonly sourceEventId: string;
  readonly values: readonly PageValue[];
}

export type PageVersion = Pick<StoredPage, "pageId" | "version">;

export interface PageCardPicture extends PageVersion {
  readonly sourceEventId: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly trustLevel: TrustLevel;
  readonly recordIds: readonly string[];
}

const DataJson = Schema.fromJsonString(Schema.Json);

const RecordIdsJson = Schema.fromJsonString(Schema.Array(Schema.String));

const encodeData = Schema.encodeSync(DataJson);

const decodeData = Schema.decodeUnknownSync(DataJson);

const encodeRecordIds = Schema.encodeSync(RecordIdsJson);

const decodeRecordIds = Schema.decodeUnknownSync(RecordIdsJson);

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
  sources: decodeDeclaredSources(made.sources),
  trustLevel: made.trustLevel,
  readUntrustedFileText: made.readUntrustedFileText,
  createdAt: page.createdAt,
  changedAt: made.createdAt,
  lastOpenedAt: page.lastOpenedAt ?? undefined,
  forgetCount: page.forgetCount,
});

const valueColumnsOf = ({
  data,
  readAt,
  trustLevel,
  readUntrustedFileText,
  recordIds,
}: PageValue) => ({
  data: encodeData(data),
  readAt,
  trustLevel,
  readUntrustedFileText,
  recordIds: encodeRecordIds(recordIds),
});

const makeBillyPages = (ownerId: OwnerId) =>
  Effect.gen(function* makeBillyPagesEffect() {
    const { database } = yield* AgentStorage;
    const files = yield* Files;

    const currentPages = () =>
      database
        .select({ page: billyPages, made: billyPageVersions })
        .from(billyPages)
        .innerJoin(
          billyPageVersions,
          and(
            eq(billyPageVersions.pageId, billyPages.pageId),
            eq(billyPageVersions.version, billyPages.version)
          )
        );

    const byId = (pageId: string) =>
      currentPages()
        .where(eq(billyPages.pageId, pageId))
        .pipe(
          Effect.map(([row]) =>
            Option.fromUndefinedOr(row).pipe(Option.map(pageOf))
          )
        );

    const list = currentPages()
      .orderBy(desc(billyPageVersions.createdAt), desc(billyPages.pageId))
      .pipe(Effect.map((rows) => rows.map(pageOf)));

    const writeValue = (page: PageVersion, value: PageValue) => {
      const columns = valueColumnsOf(value);
      return database
        .insert(billyPageValues)
        .values({
          pageId: page.pageId,
          version: page.version,
          source: value.source,
          ...columns,
        })
        .onConflictDoUpdate({
          target: [
            billyPageValues.pageId,
            billyPageValues.version,
            billyPageValues.source,
          ],
          set: columns,
          setWhere: sql`${billyPageValues.readAt} <= excluded.read_at`,
        });
    };

    const store = ({
      name,
      locale,
      layout,
      sources,
      trustLevel,
      readUntrustedFileText,
      sourceEventId,
      values,
    }: NewPage) =>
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
            cardEventId: sourceEventId,
          });
          yield* database.insert(billyPageVersions).values({
            ...page,
            name,
            locale,
            layout,
            sources: encodeDeclaredSources(sources),
            trustLevel,
            readUntrustedFileText,
            sourceEventId,
            createdAt,
          });
          yield* Effect.forEach(values, (value) => writeValue(page, value), {
            discard: true,
          });
          return page;
        })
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
        .pipe(
          Effect.map((rows) =>
            rows.map(
              ({
                source,
                data,
                readAt,
                trustLevel,
                readUntrustedFileText,
                recordIds,
              }): PageValue => ({
                source,
                data: decodeData(data),
                readAt,
                trustLevel,
                readUntrustedFileText,
                recordIds: decodeRecordIds(recordIds),
              })
            )
          )
        );

    const keepValue = (read: StoredPage, value: PageValue) =>
      database.transaction(() =>
        Effect.gen(function* keepValueEffect() {
          const now = yield* byId(read.pageId);
          const isSamePage = Option.exists(
            now,
            ({ version, forgetCount }) =>
              version === read.version && forgetCount === read.forgetCount
          );
          if (isSamePage) {
            yield* writeValue(read, value);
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

    const keepCardPicture = Effect.fnUntraced(function* keepCardPicture({
      pageId,
      version,
      recordIds,
      ...picture
    }: PageCardPicture) {
      const kept = yield* files.keepPagePicture({
        ...picture,
        mediaType: pagePictureMediaType,
      });
      if (Option.isSome(kept)) {
        yield* database
          .insert(billyPageFiles)
          .values({
            fileId: kept.value.fileId,
            pageId,
            version,
            purpose: "card",
            recordIds: encodeRecordIds(recordIds),
            createdAt: kept.value.createdAt,
          })
          .onConflictDoNothing();
      }
    });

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
      lastValuesOf,
      keepValue,
      markOpened,
      keepCardPicture,
      cardPictureOf,
      requestCard,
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
