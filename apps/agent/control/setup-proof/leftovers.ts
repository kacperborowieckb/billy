import { existsSync } from "node:fs";

import { Effect, Schedule } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { instanceNamesOf } from "../instance/instance-names.ts";
import {
  differenceOf,
  linesNaming,
  orphanedSnapshots,
  readResourceLists,
  withoutSnapshots,
} from "./resource-lists.ts";
import type { ResourceLists } from "./resource-lists.ts";

export const instanceResourceNamesOf = (instance: string) => {
  const {
    worker,
    workflow,
    database,
    bucket,
    containerApplication,
    imageRepository,
  } = instanceNamesOf(instance);
  return [
    worker,
    workflow,
    database,
    bucket,
    containerApplication,
    imageRepository,
  ];
};

export interface LeftoverQuery {
  readonly before: ResourceLists;
  readonly names: readonly string[];
  readonly folders: readonly string[];
  readonly checks: number;
}

const readState = (
  api: AccountApi,
  { before, names, folders }: LeftoverQuery
) =>
  readResourceLists(api).pipe(
    Effect.map((lists) => ({
      lists,
      left: [
        ...linesNaming(lists, names),
        ...orphanedSnapshots(before, lists),
        ...folders
          .filter((folder) => existsSync(folder))
          .map((folder) => `Folder: ${folder}`),
      ],
      differences: differenceOf(
        withoutSnapshots(before),
        withoutSnapshots(lists)
      ),
    }))
  );

const repeatedUntil = (
  query: LeftoverQuery,
  isDone: (state: {
    left: readonly string[];
    differences: readonly unknown[];
  }) => boolean
) => ({
  schedule: Schedule.spaced("5 seconds"),
  times: query.checks,
  until: isDone,
});

export const waitForNoLeftovers = (api: AccountApi, query: LeftoverQuery) =>
  readState(api, query).pipe(
    Effect.repeat(repeatedUntil(query, ({ left }) => left.length === 0)),
    Effect.map(({ left }) => left)
  );

export const waitUntilBack = (api: AccountApi, query: LeftoverQuery) =>
  readState(api, query).pipe(
    Effect.repeat(
      repeatedUntil(
        query,
        ({ left, differences }) => left.length === 0 && differences.length === 0
      )
    )
  );
