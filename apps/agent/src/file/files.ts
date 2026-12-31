import {
  and,
  desc,
  eq,
  getColumns,
  gte,
  inArray,
  lt,
  notInArray,
  sql,
} from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { billyPageFiles } from "../billy-page/billy-page-schema.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import type { TrustLevel } from "../notes/note.ts";
import { bestMatchesUpTo, wordFormMatchesOf } from "../notes/notes-fts.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { FileObjects } from "./file-objects.ts";
import { fileRecordCopies, files, fileTextReads } from "./file-schema.ts";
import { firstFileVersion } from "./file.ts";
import type {
  ExtractState,
  FileKind,
  FileOrigin,
  MadeFileOrigin,
  ReceivedFileKind,
} from "./file.ts";
import { bestFileMatchFirst, fileMatchesQuery, filesFts } from "./files-fts.ts";

export interface KeepFileRequest {
  readonly kind: ReceivedFileKind;
  readonly mediaType: string;
  readonly name: string;
  readonly ownerCaption?: string | undefined;
  readonly bytes: Uint8Array;
  readonly pageCount?: number | undefined;
  readonly durationSeconds?: number | undefined;
  readonly sourceEventId: string;
  readonly channel: ChannelName;
  readonly origin: Exclude<FileOrigin, MadeFileOrigin>;
  readonly trustLevel: TrustLevel;
  readonly receivedAt?: DateTime.Utc | undefined;
}

export interface JobTextFile {
  readonly jobId: string;
  readonly sourceEventId: string;
  readonly name: string;
  readonly text: string;
  readonly trustLevel: TrustLevel;
}

export type FirstLookText = Pick<
  JobTextFile,
  "sourceEventId" | "name" | "text"
>;

export interface JobPicture {
  readonly jobId: string;
  readonly sourceEventId: string;
  readonly name: string;
  readonly caption: string;
  readonly bytes: Uint8Array;
}

export interface PageFile {
  readonly sourceEventId: string;
  readonly name: string;
  readonly kind: FileKind;
  readonly mediaType: string;
  readonly text: string;
  readonly bytes: Uint8Array;
  readonly trustLevel: TrustLevel;
}

export const jobPictureMediaType = "image/jpeg";

export const jobTextMediaType = "text/markdown";

export type FileExtract =
  | { readonly state: "done"; readonly text: string }
  | { readonly state: Exclude<ExtractState, "done" | "pending"> };

export type StoredFile = typeof files.$inferSelect;

export interface FindFilesRequest {
  readonly query?: string | undefined;
  readonly kind?: FileKind | undefined;
  readonly from?: string | undefined;
  readonly before?: string | undefined;
  readonly limit: number;
}

type MadeFile = Pick<
  StoredFile,
  | "origin"
  | "jobId"
  | "sourceEventId"
  | "name"
  | "kind"
  | "mediaType"
  | "byteSize"
  | "trustLevel"
  | "extract"
>;

type MadeText = Pick<
  MadeFile,
  "origin" | "jobId" | "sourceEventId" | "name" | "trustLevel"
> & { readonly text: string };

const isForOwner = sql`(${files.origin} <> 'billy_page' OR ${files.fileId} IN (SELECT ${billyPageFiles.fileId} FROM ${billyPageFiles} WHERE ${eq(billyPageFiles.purpose, "copy")}))`;

const filtersOf = ({ kind, from, before }: FindFilesRequest) =>
  and(
    kind === undefined ? undefined : eq(files.kind, kind),
    from === undefined ? undefined : gte(files.createdAt, from),
    before === undefined ? undefined : lt(files.createdAt, before),
    isForOwner
  );

const makeFiles = (ownerId: OwnerId) =>
  Effect.gen(function* makeFilesEffect() {
    const { database } = yield* AgentStorage;
    const objects = yield* FileObjects;

    const rowOfSource = (sourceEventId: string) =>
      database
        .select()
        .from(files)
        .where(eq(files.sourceEventId, sourceEventId))
        .pipe(Effect.map(([row]) => row));

    const keptRow = Effect.fnUntraced(function* keptRow({
      bytes,
      ownerCaption,
      pageCount,
      durationSeconds,
      receivedAt,
      ...request
    }: KeepFileRequest) {
      yield* database
        .insert(files)
        .values({
          ...request,
          fileId: crypto.randomUUID(),
          ownerId,
          byteSize: bytes.byteLength,
          caption: ownerCaption ?? null,
          pageCount: pageCount ?? null,
          durationSeconds: durationSeconds ?? null,
          version: firstFileVersion,
          extractState: "pending",
          createdAt: DateTime.formatIso(receivedAt ?? (yield* DateTime.now)),
        })
        .onConflictDoNothing({ target: files.sourceEventId });
      const row = yield* rowOfSource(request.sourceEventId);
      return (
        row ?? (yield* Effect.die("The File is neither written nor found"))
      );
    });

    const keep = Effect.fnUntraced(function* keep(request: KeepFileRequest) {
      const row = yield* keptRow(request);
      yield* objects.put({
        fileId: row.fileId,
        version: row.version,
        mediaType: row.mediaType,
        bytes: request.bytes,
      });
      if ((yield* rowOfSource(request.sourceEventId))?.fileId !== row.fileId) {
        yield* objects.deleteEveryVersion(row.fileId);
      }
      return row;
    });

    const insertMade = Effect.fnUntraced(function* insertMade(file: MadeFile) {
      return database.insert(files).values({
        ...file,
        fileId: crypto.randomUUID(),
        ownerId,
        channel: null,
        version: firstFileVersion,
        extractState: "done",
        createdAt: DateTime.formatIso(yield* DateTime.now),
      });
    });

    const madeFileRow = Effect.fnUntraced(function* madeFileRow(
      file: MadeFile
    ) {
      const insert = yield* insertMade(file);
      yield* insert.onConflictDoNothing({ target: files.sourceEventId });
      const row = yield* rowOfSource(file.sourceEventId);
      return (
        row ?? (yield* Effect.die("The made File is neither written nor found"))
      );
    });

    const madeTextRow = ({ text, ...file }: MadeText) =>
      madeFileRow({
        ...file,
        kind: "text",
        mediaType: jobTextMediaType,
        byteSize: new TextEncoder().encode(text).byteLength,
        extract: text,
      });

    const keepJobText = (file: JobTextFile) =>
      madeTextRow({ ...file, origin: "background_job" });

    const keepFirstLookText = (file: FirstLookText) =>
      madeTextRow({
        ...file,
        jobId: null,
        origin: "first_look",
        trustLevel: "untrusted",
      });

    const keepPicture = Effect.fnUntraced(function* keepPicture(
      bytes: Uint8Array,
      file: Omit<MadeFile, "byteSize" | "kind">
    ) {
      const row = yield* madeFileRow({
        ...file,
        kind: "photo",
        byteSize: bytes.byteLength,
      });
      const { fileId, version, mediaType } = row;
      yield* objects.put({ fileId, version, mediaType, bytes });
      if ((yield* rowOfSource(file.sourceEventId))?.fileId === fileId) {
        return Option.some<StoredFile>(row);
      }
      yield* objects.deleteEveryVersion(fileId);
      return Option.none<StoredFile>();
    });

    const keepJobPicture = ({ caption, bytes, ...file }: JobPicture) =>
      keepPicture(bytes, {
        ...file,
        origin: "background_job",
        mediaType: jobPictureMediaType,
        trustLevel: "untrusted",
        extract: caption,
      });

    const insertPageFile = Effect.fnUntraced(function* insertPageFile({
      bytes,
      text,
      ...file
    }: PageFile) {
      const insert = yield* insertMade({
        ...file,
        origin: "billy_page",
        jobId: null,
        byteSize: bytes.byteLength,
        extract: text,
      });
      const [row] = yield* insert.returning();
      return row ?? (yield* Effect.die("The File of a page is not written"));
    });

    const writeBytes = (
      { fileId, version, mediaType }: StoredFile,
      bytes: Uint8Array
    ) => objects.put({ fileId, version, mediaType, bytes });

    const deleteJobPicture = Effect.fnUntraced(function* deleteJobPicture(
      fileId: string
    ) {
      yield* objects.deleteEveryVersion(fileId);
      yield* database.delete(files).where(eq(files.fileId, fileId));
    });

    const deleteOfJob = Effect.fnUntraced(function* deleteOfJob(jobId: string) {
      const made = yield* database
        .select({ fileId: files.fileId, kind: files.kind })
        .from(files)
        .where(eq(files.jobId, jobId));
      const fileIds = made.map(({ fileId }) => fileId);
      if (fileIds.length === 0) {
        return;
      }
      yield* Effect.forEach(
        made.filter(({ kind }) => kind === "photo"),
        ({ fileId }) => objects.deleteEveryVersion(fileId),
        { discard: true }
      );
      yield* database
        .delete(fileTextReads)
        .where(inArray(fileTextReads.fileId, fileIds));
      yield* database
        .delete(fileRecordCopies)
        .where(inArray(fileRecordCopies.fileId, fileIds));
      yield* database.delete(files).where(eq(files.jobId, jobId));
      yield* database.run(
        sql`INSERT INTO files_fts(files_fts) VALUES('optimize')`
      );
    });

    const recordExtract = (fileId: string, extract: FileExtract) =>
      database
        .update(files)
        .set({
          extractState: extract.state,
          extract: extract.state === "done" ? extract.text : null,
        })
        .where(eq(files.fileId, fileId))
        .pipe(Effect.asVoid);

    const recordTextRead = (fileId: string, turnEventId: string) =>
      database
        .insert(fileTextReads)
        .values({ fileId, eventId: turnEventId })
        .onConflictDoNothing()
        .pipe(Effect.asVoid);

    const ofSourceEvent = rowOfSource;

    const carryTextReads = Effect.fnUntraced(function* carryTextReads(
      fromEventId: string,
      toEventId: string
    ) {
      const read = yield* database
        .select()
        .from(fileTextReads)
        .where(eq(fileTextReads.eventId, fromEventId));
      yield* Effect.forEach(
        read,
        ({ fileId }) => recordTextRead(fileId, toEventId),
        { discard: true }
      );
    });

    const recordTextReadsOfRecords = (
      recordIds: readonly string[],
      turnEventId: string
    ) => {
      const ids = sql`(SELECT value FROM json_each(${JSON.stringify(recordIds)}))`;
      return database
        .run(
          sql`INSERT OR IGNORE INTO file_text_reads (file_id, event_id)
            SELECT file_id, ${turnEventId} FROM files WHERE file_id IN ${ids}
            UNION SELECT file_id, ${turnEventId} FROM file_record_copies WHERE record_id IN ${ids}`
        )
        .pipe(Effect.asVoid);
    };

    const list = database.select().from(files).where(isForOwner);

    const byId = (fileId: string) =>
      database
        .select()
        .from(files)
        .where(eq(files.fileId, fileId))
        .pipe(Effect.map(([row]) => Option.fromUndefinedOr(row)));

    const matching = (
      match: string,
      request: FindFilesRequest,
      alreadyFound: readonly StoredFile[]
    ) =>
      database
        .select(getColumns(files))
        .from(filesFts)
        .innerJoin(files, eq(files.fileId, filesFts.fileId))
        .where(
          and(
            fileMatchesQuery(match),
            filtersOf(request),
            notInArray(
              files.fileId,
              alreadyFound.map(({ fileId }) => fileId)
            )
          )
        )
        .orderBy(bestFileMatchFirst, desc(files.createdAt))
        .limit(request.limit);

    const find = Effect.fnUntraced(function* find(request: FindFilesRequest) {
      const matches = wordFormMatchesOf(request.query ?? "");
      if (matches.length === 0) {
        return yield* database
          .select()
          .from(files)
          .where(filtersOf(request))
          .orderBy(desc(files.createdAt))
          .limit(request.limit);
      }
      return yield* bestMatchesUpTo(
        matches,
        request.limit,
        (match, limit, alreadyFound: readonly StoredFile[]) =>
          matching(match, { ...request, limit }, alreadyFound)
      );
    });

    return {
      keep,
      keepJobText,
      keepFirstLookText,
      keepJobPicture,
      insertPageFile,
      writeBytes,
      deleteBytes: objects.deleteEveryVersion,
      deleteJobPicture,
      deleteOfJob,
      ofSourceEvent,
      bytesOf: objects.bytesOf,
      recordExtract,
      recordTextRead,
      recordTextReadsOfRecords,
      carryTextReads,
      list,
      byId,
      find,
    };
  });

export class Files extends Context.Service<
  Files,
  Effect.Success<ReturnType<typeof makeFiles>>
>()("Files") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(Files, makeFiles(ownerId));
}
