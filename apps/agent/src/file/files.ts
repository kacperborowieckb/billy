import { eq } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { FileObjects } from "./file-objects.ts";
import { files, fileTextReads } from "./file-schema.ts";
import { firstFileVersion } from "./file.ts";
import type { ExtractState, FileKind, FileOrigin } from "./file.ts";

export interface KeepFileRequest {
  readonly kind: FileKind;
  readonly mediaType: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly pageCount?: number | undefined;
  readonly durationSeconds?: number | undefined;
  readonly sourceEventId: string;
  readonly channel: ChannelName;
  readonly origin: FileOrigin;
  readonly trustLevel: TrustLevel;
}

export type FileExtract =
  | { readonly state: "done"; readonly text: string }
  | { readonly state: Exclude<ExtractState, "done" | "pending"> };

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
      pageCount,
      durationSeconds,
      ...request
    }: KeepFileRequest) {
      yield* database
        .insert(files)
        .values({
          ...request,
          fileId: crypto.randomUUID(),
          ownerId,
          byteSize: bytes.byteLength,
          pageCount: pageCount ?? null,
          durationSeconds: durationSeconds ?? null,
          version: firstFileVersion,
          extractState: "pending",
          createdAt: DateTime.formatIso(yield* DateTime.now),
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

    const list = database.select().from(files);

    return {
      keep,
      ofSourceEvent,
      bytesOf: objects.bytesOf,
      recordExtract,
      recordTextRead,
      carryTextReads,
      list,
    };
  });

export class Files extends Context.Service<
  Files,
  Effect.Success<ReturnType<typeof makeFiles>>
>()("Files") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(Files, makeFiles(ownerId));
}
