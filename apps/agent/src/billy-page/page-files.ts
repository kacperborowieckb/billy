import { and, eq, sql } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { files as filesTable } from "../file/file-schema.ts";
import type { Files, PageFile, StoredFile } from "../file/files.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { billyPageFiles } from "./billy-page-schema.ts";
import type { FinishedPagePurpose } from "./billy-page-values.ts";
import type { ReadPageVersion } from "./billy-pages.ts";
import { encodeTextList } from "./page-value.ts";

export interface NewPageFile extends PageFile {
  readonly purpose: FinishedPagePurpose;
  readonly recordIds: readonly string[];
}

interface PageFilesParts<Failure> {
  readonly database: AgentStorage["Service"]["database"];
  readonly files: Files["Service"];
  readonly isUnchanged: (
    page: ReadPageVersion
  ) => Effect.Effect<boolean, Failure>;
}

const copyEventPrefixOf = (eventId: string) => `${eventId}:page-copy:`;

export const newCopyEventIdOf = (eventId: string) =>
  `${copyEventPrefixOf(eventId)}${crypto.randomUUID()}`;

const linkOf = (fileId: string) => eq(billyPageFiles.fileId, fileId);

export const pageFilesOf = <Failure>({
  database,
  files,
  isUnchanged,
}: PageFilesParts<Failure>) => {
  const start = (
    { pageId, version, forgetCount }: ReadPageVersion,
    { purpose: _purpose, recordIds, ...file }: NewPageFile
  ) =>
    database.transaction(() =>
      Effect.gen(function* startEffect() {
        if (!(yield* isUnchanged({ pageId, version, forgetCount }))) {
          return Option.none<StoredFile>();
        }
        const row = yield* files.insertPageFile(file);
        yield* database.insert(billyPageFiles).values({
          fileId: row.fileId,
          pageId,
          version,
          purpose: "unfinished",
          recordIds: encodeTextList(recordIds),
          createdAt: DateTime.formatIso(yield* DateTime.now),
        });
        return Option.some(row);
      })
    );

  const discard = Effect.fnUntraced(
    function* discard(fileId: string) {
      yield* files.deleteBytes(fileId);
      yield* database.transaction(() =>
        Effect.gen(function* discardRows() {
          yield* database.delete(billyPageFiles).where(linkOf(fileId));
          yield* database
            .delete(filesTable)
            .where(eq(filesTable.fileId, fileId));
        })
      );
    },
    Effect.catchCause((cause) =>
      Effect.logError("An unfinished File of a page was not deleted", cause)
    )
  );

  const keepFile = Effect.fnUntraced(function* keepFile(
    page: ReadPageVersion,
    file: NewPageFile
  ) {
    const started = yield* start(page, file);
    if (Option.isNone(started)) {
      return started;
    }
    const { fileId } = started.value;
    yield* files
      .writeBytes(started.value, file.bytes)
      .pipe(Effect.onError(() => discard(fileId)));
    const finished = yield* database
      .update(billyPageFiles)
      .set({ purpose: file.purpose })
      .where(linkOf(fileId))
      .returning({ fileId: billyPageFiles.fileId });
    if (finished.length === 0) {
      yield* files.deleteBytes(fileId);
      return Option.none<StoredFile>();
    }
    return started;
  });

  const copiesMadeIn = (eventId: string) => {
    const prefix = copyEventPrefixOf(eventId);
    return database
      .select({ file: filesTable })
      .from(filesTable)
      .innerJoin(billyPageFiles, eq(billyPageFiles.fileId, filesTable.fileId))
      .where(
        and(
          eq(billyPageFiles.purpose, "copy"),
          sql`substr(${filesTable.sourceEventId}, 1, ${prefix.length}) = ${prefix}`
        )
      )
      .orderBy(filesTable.createdAt)
      .pipe(Effect.map((rows) => rows.map(({ file }) => file)));
  };

  return { keepFile, copiesMadeIn };
};
