import { existsSync } from "node:fs";

import { Effect, Option, Schedule } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { listContainerApplications } from "../instance/container-application.ts";
import { instanceNamesOf } from "../instance/instance-names.ts";
import { retryOnNetworkFailure } from "./network-retry.ts";
import { linesNaming, readResourceLists } from "./resource-lists.ts";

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

export const findApplicationId = (api: AccountApi, instance: string) =>
  listContainerApplications(api).pipe(
    retryOnNetworkFailure,
    Effect.map((applications) =>
      Option.fromNullishOr(
        applications.find(
          ({ name }) => name === instanceNamesOf(instance).containerApplication
        )?.id
      )
    )
  );

export interface LeftoverQuery {
  readonly names: readonly string[];
  readonly applicationId: Option.Option<string>;
  readonly folders: readonly string[];
  readonly checks: number;
}

const readLeftovers =
  ({ names, applicationId, folders }: LeftoverQuery) =>
  (api: AccountApi) =>
    readResourceLists(api).pipe(
      Effect.map((lists) => [
        ...linesNaming(lists, [...names, ...Option.toArray(applicationId)]),
        ...folders
          .filter((folder) => existsSync(folder))
          .map((folder) => `Folder: ${folder}`),
      ])
    );

export const waitForNoLeftovers = (api: AccountApi, query: LeftoverQuery) =>
  readLeftovers(query)(api).pipe(
    Effect.repeat({
      schedule: Schedule.spaced("5 seconds"),
      times: query.checks,
      until: (lines) => lines.length === 0,
    })
  );
