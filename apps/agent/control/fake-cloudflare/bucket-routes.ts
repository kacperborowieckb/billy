import type { FakeFile } from "./account-contents.ts";
import {
  accept,
  cursorPageOf,
  decline,
  numberParameter,
  refusals,
} from "./answers.ts";
import { whenFound } from "./route.ts";
import type { ChangeCall, Route, RouteCall } from "./route.ts";
import { unprovenRefusals } from "./unproven-answers.ts";

const largestFileCount = 1000;

const whenR2IsOn =
  <Call extends RouteCall>(answer: (call: Call) => Response) =>
  (call: Call) =>
    call.account.hasR2 ? answer(call) : decline(unprovenRefusals.r2NotTurnedOn);

const filesOfBucket = ({ account: { contents }, reference }: RouteCall) =>
  contents.buckets.includes(reference)
    ? contents.files.filter(({ bucket }) => bucket === reference)
    : undefined;

const whenBucketExists = whenFound(filesOfBucket, () =>
  decline(refusals.bucketMissing)
);

const withBucket = <Call extends RouteCall>(
  answer: (files: readonly FakeFile[], call: Call) => Response
) => whenR2IsOn(whenBucketExists(answer));

const deleteFiles = withBucket((files, call: ChangeCall) => {
  const keys = call.body as readonly string[];
  if (keys.length === 0 || keys.length > largestFileCount) {
    return decline(refusals.fileCountOutOfRange);
  }
  const { contents } = call.account;
  const removed = files.filter(({ key }) => keys.includes(key));
  if (removed.length > 0) {
    call.change(call.reference, {
      ...contents,
      files: contents.files.filter((file) => !removed.includes(file)),
    });
  }
  const missing = keys.length - removed.length;
  return missing === 0
    ? accept(removed.map(({ key }) => ({ key })))
    : decline(refusals.fileMissing, missing);
});

const deleteBucket = withBucket((files, call: ChangeCall) => {
  if (files.length > 0) {
    return decline({
      status: 409,
      code: 10_008,
      message: `The bucket you tried to delete (${call.reference}) is not empty (account ${call.account.id}).`,
    });
  }
  const { contents } = call.account;
  call.change(call.reference, {
    ...contents,
    buckets: contents.buckets.filter((bucket) => bucket !== call.reference),
  });
  return accept({});
});

const makeBucket = whenR2IsOn(({ account, body, change }: ChangeCall) => {
  const { name } = body as { readonly name: string };
  const { contents } = account;
  if (contents.buckets.includes(name)) {
    return decline(refusals.bucketExists);
  }
  change(name, { ...contents, buckets: [...contents.buckets, name] });
  return accept({ name, storage_class: "Standard" });
});

export const bucketRoutes: readonly Route[] = [
  {
    method: "POST",
    path: /^r2\/buckets$/u,
    changes: "r2-bucket",
    answer: makeBucket,
  },
  {
    method: "GET",
    path: /^r2\/buckets$/u,
    answer: whenR2IsOn(({ account: { contents }, url }) => {
      const perPage = numberParameter(url, "per_page", 20);
      const { shown, nextCursor } = cursorPageOf(
        contents.buckets,
        url,
        perPage
      );
      return accept(
        { buckets: shown.map((name) => ({ name })) },
        {
          total_count: contents.buckets.length,
          ...(nextCursor === undefined
            ? {}
            : { cursor: nextCursor, per_page: perPage }),
        }
      );
    }),
  },
  {
    method: "GET",
    path: /^r2\/buckets\/(?<reference>[^/]+)$/u,
    answer: withBucket((_, { reference }) =>
      accept({
        name: reference,
        storage_class: "Standard",
        jurisdiction: "default",
      })
    ),
  },
  {
    method: "GET",
    path: /^r2\/buckets\/(?<reference>[^/]+)\/objects$/u,
    answer: withBucket((files, { url }) => {
      const perPage = numberParameter(url, "per_page", 20);
      if (perPage > largestFileCount) {
        return decline(refusals.filePageTooLarge);
      }
      const { shown, nextCursor } = cursorPageOf(files, url, perPage);
      const listed = shown.map(({ key, sizeBytes }) => ({
        key,
        size: sizeBytes,
        storage_class: "Standard",
      }));
      return nextCursor === undefined
        ? accept(listed)
        : accept(listed, {
            cursor: nextCursor,
            is_truncated: true,
            per_page: perPage,
          });
    }),
  },
  {
    method: "DELETE",
    path: /^r2\/buckets\/(?<reference>[^/]+)\/objects$/u,
    changes: "r2-files",
    answer: deleteFiles,
  },
  {
    method: "DELETE",
    path: /^r2\/buckets\/(?<reference>[^/]+)$/u,
    changes: "r2-bucket",
    answer: deleteBucket,
  },
];
