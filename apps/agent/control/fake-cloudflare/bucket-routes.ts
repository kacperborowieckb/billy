import type { FakeFile } from "./account-contents.ts";
import {
  accept,
  cursorPageOf,
  decline,
  numberParameter,
  refusals,
} from "./answers.ts";
import type { Route, RouteCall } from "./route.ts";
import { unprovenRefusals } from "./unproven-answers.ts";

const largestFileCount = 1000;

const whenR2IsOn =
  (answer: (call: RouteCall) => Response) => (call: RouteCall) =>
    call.account.hasR2 ? answer(call) : decline(unprovenRefusals.r2NotTurnedOn);

const withBucket = (
  answer: (files: readonly FakeFile[], call: RouteCall) => Response
) =>
  whenR2IsOn((call) => {
    const { buckets, files } = call.account.contents;
    return buckets.includes(call.name)
      ? answer(
          files.filter(({ bucket }) => bucket === call.name),
          call
        )
      : decline(refusals.bucketMissing);
  });

const deleteFiles = withBucket((files, call) => {
  const keys = call.body as readonly string[];
  if (keys.length === 0 || keys.length > largestFileCount) {
    return decline(refusals.fileCountOutOfRange);
  }
  const { contents } = call.account;
  const removed = files.filter(({ key }) => keys.includes(key));
  call.change(call.name, {
    ...contents,
    files: contents.files.filter((file) => !removed.includes(file)),
  });
  const missing = keys.length - removed.length;
  return missing === 0
    ? accept(removed.map(({ key }) => ({ key })))
    : decline(refusals.fileMissing, missing);
});

const deleteBucket = withBucket((files, call) => {
  if (files.length > 0) {
    return decline({
      status: 409,
      code: 10_008,
      message: `The bucket you tried to delete (${call.name}) is not empty (account ${call.account.id}).`,
    });
  }
  const { contents } = call.account;
  call.change(call.name, {
    ...contents,
    buckets: contents.buckets.filter((bucket) => bucket !== call.name),
  });
  return accept({});
});

export const bucketRoutes: readonly Route[] = [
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
    path: /^r2\/buckets\/(?<name>[^/]+)$/u,
    answer: withBucket((_, { name }) =>
      accept({ name, storage_class: "Standard", jurisdiction: "default" })
    ),
  },
  {
    method: "GET",
    path: /^r2\/buckets\/(?<name>[^/]+)\/objects$/u,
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
    path: /^r2\/buckets\/(?<name>[^/]+)\/objects$/u,
    changes: "r2-files",
    answer: deleteFiles,
  },
  {
    method: "DELETE",
    path: /^r2\/buckets\/(?<name>[^/]+)$/u,
    changes: "r2-bucket",
    answer: deleteBucket,
  },
];
