import { Context, Effect, Layer, Option } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { fileObjectKeyOf, filePrefixOf } from "./file-object-key.ts";

export type FileBucket = Pick<R2Bucket, "put" | "get" | "list" | "delete">;

export interface FileObject {
  readonly fileId: string;
  readonly version: number;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

export const deleteObjectsUnder = Effect.fnUntraced(
  function* deleteObjectsUnder(
    bucket: Pick<FileBucket, "list" | "delete">,
    prefix: string
  ) {
    let hasMore = true;
    while (hasMore) {
      const { objects, truncated } = yield* Effect.tryPromise(() =>
        bucket.list({ prefix })
      );
      if (objects.length > 0) {
        yield* Effect.tryPromise(() =>
          bucket.delete(objects.map(({ key }) => key))
        );
      }
      hasMore = truncated;
    }
  }
);

const makeFileObjects = (ownerId: OwnerId, bucket: () => FileBucket) => {
  const put = ({ fileId, version, mediaType, bytes }: FileObject) =>
    Effect.tryPromise(() =>
      bucket().put(fileObjectKeyOf(ownerId, fileId, version), bytes, {
        httpMetadata: { contentType: mediaType },
      })
    ).pipe(Effect.asVoid);

  const bytesOf = Effect.fnUntraced(function* bytesOf(
    fileId: string,
    version: number
  ) {
    const stored = yield* Effect.tryPromise(() =>
      bucket().get(fileObjectKeyOf(ownerId, fileId, version))
    );
    if (stored === null) {
      return Option.none<Uint8Array>();
    }
    const buffer = yield* Effect.tryPromise(() => stored.arrayBuffer());
    return Option.some(new Uint8Array(buffer));
  });

  const deleteEveryVersion = (fileId: string) =>
    deleteObjectsUnder(bucket(), filePrefixOf(ownerId, fileId));

  return { put, bytesOf, deleteEveryVersion };
};

export class FileObjects extends Context.Service<
  FileObjects,
  ReturnType<typeof makeFileObjects>
>()("FileObjects") {
  static readonly layer = (ownerId: OwnerId, bucket: () => FileBucket) =>
    Layer.sync(FileObjects, () => makeFileObjects(ownerId, bucket));
}
