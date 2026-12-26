import { Effect, Schema } from "effect";

import { missingAsNone } from "../cloudflare/cloudflare-api.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { CloudflareRefused } from "../cloudflare/cloudflare-refused.ts";

const filesPerCall = 1000;

const missingFileCode = 10_007;

const FileSchema = Schema.Struct({ key: Schema.String, size: Schema.Number });

const bucketPath = (bucket: string) => `r2/buckets/${bucket}`;

const readFiles = (
  api: AccountApi,
  bucket: string,
  cursor?: string | undefined
) =>
  api.readCursorPage(
    { path: `${bucketPath(bucket)}/objects`, perPage: filesPerCall, cursor },
    FileSchema
  );

const countExistingFiles = Effect.fnUntraced(function* countExistingFiles(
  api: AccountApi,
  bucket: string
) {
  let count = 0;
  let sizeBytes = 0;
  let cursor: string | undefined;
  do {
    const page = yield* readFiles(api, bucket, cursor);
    count += page.items.length;
    sizeBytes += page.items.reduce((sum, { size }) => sum + size, 0);
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return { count, sizeBytes };
});

export const countBucketFiles = (api: AccountApi, bucket: string) =>
  countExistingFiles(api, bucket).pipe(missingAsNone);

const saysFileIsMissing = (failure: unknown) =>
  failure instanceof CloudflareRefused &&
  failure.status === 200 &&
  failure.code === missingFileCode;

const deleteFiles = (
  api: AccountApi,
  bucket: string,
  keys: readonly string[]
) =>
  api
    .change({
      method: "DELETE",
      path: `${bucketPath(bucket)}/objects`,
      body: keys,
    })
    .pipe(Effect.catchIf(saysFileIsMissing, () => Effect.void));

const deleteAllFiles = Effect.fnUntraced(function* deleteAllFiles(
  api: AccountApi,
  bucket: string
) {
  let earlierFirstKey: string | undefined;
  for (;;) {
    const { items } = yield* readFiles(api, bucket);
    const firstKey = items[0]?.key;
    if (firstKey === undefined || firstKey === earlierFirstKey) {
      return;
    }
    yield* deleteFiles(
      api,
      bucket,
      items.map(({ key }) => key)
    );
    earlierFirstKey = firstKey;
  }
});

export const deleteBucketWithFiles = (api: AccountApi, bucket: string) =>
  deleteAllFiles(api, bucket).pipe(
    Effect.andThen(api.change({ method: "DELETE", path: bucketPath(bucket) })),
    missingAsNone,
    Effect.asVoid
  );
