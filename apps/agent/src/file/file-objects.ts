import { Context, Effect, Layer } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { fileObjectKeyOf, filePrefixOf } from "./file-object-key.ts";

export type FileBucket = Pick<R2Bucket, "put" | "list" | "delete">;

export interface FileObject {
  readonly fileId: string;
  readonly version: number;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

const makeFileObjects = (ownerId: OwnerId, bucket: () => FileBucket) => {
  const put = ({ fileId, version, mediaType, bytes }: FileObject) =>
    Effect.tryPromise(() =>
      bucket().put(fileObjectKeyOf(ownerId, fileId, version), bytes, {
        httpMetadata: { contentType: mediaType },
      })
    ).pipe(Effect.asVoid);

  const deleteEveryVersion = Effect.fnUntraced(function* deleteEveryVersion(
    fileId: string
  ) {
    const prefix = filePrefixOf(ownerId, fileId);
    let hasMore = true;
    while (hasMore) {
      const { objects, truncated } = yield* Effect.tryPromise(() =>
        bucket().list({ prefix })
      );
      if (objects.length > 0) {
        yield* Effect.tryPromise(() =>
          bucket().delete(objects.map(({ key }) => key))
        );
      }
      hasMore = truncated;
    }
  });

  return { put, deleteEveryVersion };
};

export class FileObjects extends Context.Service<
  FileObjects,
  ReturnType<typeof makeFileObjects>
>()("FileObjects") {
  static readonly layer = (ownerId: OwnerId, bucket: () => FileBucket) =>
    Layer.sync(FileObjects, () => makeFileObjects(ownerId, bucket));
}
