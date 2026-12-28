import { Effect, Schema } from "effect";

import type {
  AccountApi,
  AccountFailure,
} from "../cloudflare/cloudflare-api.ts";
import { listAllImages } from "../cloudflare/container-registry.ts";
import { listContainerApplications } from "../instance/container-application.ts";
import { retryOnNetworkFailure } from "./network-retry.ts";

export type ResourceLists = Readonly<Record<string, readonly string[]>>;

const WorkerScriptSchema = Schema.Struct({ id: Schema.String });

const DatabaseSchema = Schema.Struct({
  uuid: Schema.String,
  name: Schema.String,
});

const BucketsSchema = Schema.Struct({
  buckets: Schema.Array(Schema.Struct({ name: Schema.String })),
});

const WorkflowSchema = Schema.Struct({
  name: Schema.String,
  script_name: Schema.String,
});

const NamespaceSchema = Schema.Struct({
  id: Schema.String,
  script: Schema.optionalKey(Schema.String),
  class: Schema.optionalKey(Schema.String),
});

const KeyValueNamespaceSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
});

const QueueSchema = Schema.Struct({ queue_name: Schema.String });

const SnapshotSchema = Schema.Struct({
  id: Schema.String,
  application_id: Schema.String,
});

const snapshotsKind = "Machine snapshots";

const applicationsKind = "Container applications";

const readers: Readonly<
  Record<
    string,
    (api: AccountApi) => Effect.Effect<readonly string[], AccountFailure>
  >
> = {
  "Workers scripts": (api) =>
    api
      .read("workers/scripts", Schema.Array(WorkerScriptSchema))
      .pipe(Effect.map((scripts) => scripts.map(({ id }) => id))),
  "D1 databases": (api) =>
    api
      .readPages("d1/database", DatabaseSchema)
      .pipe(
        Effect.map((databases) =>
          databases.map(({ name, uuid }) => `${name} (${uuid})`)
        )
      ),
  "R2 buckets": (api) =>
    api
      .read("r2/buckets", BucketsSchema)
      .pipe(Effect.map(({ buckets }) => buckets.map(({ name }) => name))),
  Workflows: (api) =>
    api
      .readPages("workflows", WorkflowSchema)
      .pipe(
        Effect.map((workflows) =>
          workflows.map(
            ({ name, script_name: script }) => `${name} (${script})`
          )
        )
      ),
  [applicationsKind]: (api) =>
    listContainerApplications(api).pipe(
      Effect.map((applications) =>
        applications.map(({ name, id }) => `${name} (${id})`)
      )
    ),
  "Durable Object namespaces": (api) =>
    api
      .readPages("workers/durable_objects/namespaces", NamespaceSchema)
      .pipe(
        Effect.map((namespaces) =>
          namespaces.map(
            ({ id, script = "no script", class: className = "no class" }) =>
              `${id} (${script}, ${className})`
          )
        )
      ),
  "KV namespaces": (api) =>
    api
      .readPages("storage/kv/namespaces", KeyValueNamespaceSchema)
      .pipe(
        Effect.map((namespaces) =>
          namespaces.map(({ title, id }) => `${title} (${id})`)
        )
      ),
  Queues: (api) =>
    api
      .read("queues", Schema.Array(QueueSchema))
      .pipe(Effect.map((queues) => queues.map(({ queue_name: name }) => name))),
  "Container images": (api) =>
    listAllImages(api).pipe(
      Effect.map((images) =>
        images.map(({ repository, tag }) => `${repository}:${tag}`)
      )
    ),
  [snapshotsKind]: (api) =>
    api
      .readTokenPages("containers/snapshots", SnapshotSchema)
      .pipe(
        Effect.map((snapshots) =>
          snapshots.map(
            ({ id, application_id: application }) => `${id} (${application})`
          )
        )
      ),
};

const readList = (
  api: AccountApi,
  read: (api: AccountApi) => Effect.Effect<readonly string[], AccountFailure>
) =>
  read(api).pipe(
    retryOnNetworkFailure,
    Effect.map((lines) => lines.toSorted())
  );

export const readResourceLists = Effect.fnUntraced(function* readResourceLists(
  api: AccountApi
) {
  const entries = yield* Effect.forEach(
    Object.entries(readers),
    ([kind, read]) =>
      readList(api, read).pipe(Effect.map((lines) => [kind, lines] as const)),
    { concurrency: 3 }
  );
  return Object.fromEntries(entries) as ResourceLists;
});

export interface ListDifference {
  readonly kind: string;
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

const withoutAll = (lines: readonly string[], others: readonly string[]) =>
  lines.filter((line) => !others.includes(line));

export const differenceOf = (
  before: ResourceLists,
  after: ResourceLists
): readonly ListDifference[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .toSorted()
    .map((kind) => ({
      kind,
      added: withoutAll(after[kind] ?? [], before[kind] ?? []),
      removed: withoutAll(before[kind] ?? [], after[kind] ?? []),
    }))
    .filter(({ added, removed }) => added.length + removed.length > 0);

export const renderDifference = (differences: readonly ListDifference[]) =>
  differences
    .flatMap(({ kind, added, removed }) => [
      `${kind}:`,
      ...added.map((line) => `  + ${line}`),
      ...removed.map((line) => `  - ${line}`),
    ])
    .join("\n");

export const renderLists = (lists: ResourceLists) =>
  Object.entries(lists)
    .map(([kind, lines]) => `${kind}: ${lines.length}`)
    .join("\n");

const nameTokens = (line: string) => line.split(/[^a-z0-9-]+/u);

export const linesNaming = (
  lists: ResourceLists,
  names: readonly string[]
): readonly string[] =>
  Object.entries(lists).flatMap(([kind, lines]) =>
    lines
      .filter((line) => nameTokens(line).some((token) => names.includes(token)))
      .map((line) => `${kind}: ${line}`)
  );

export const withoutSnapshots = (lists: ResourceLists): ResourceLists =>
  Object.fromEntries(
    Object.entries(lists).filter(([kind]) => kind !== snapshotsKind)
  );

const applicationIdOf = (line: string) =>
  /\((?<id>[^()]+)\)$/u.exec(line)?.groups?.["id"];

export const orphanedSnapshots = (
  before: ResourceLists,
  after: ResourceLists
): readonly string[] => {
  const knownApplications = new Set(
    (before[applicationsKind] ?? []).map(applicationIdOf)
  );
  return withoutAll(after[snapshotsKind] ?? [], before[snapshotsKind] ?? [])
    .filter((line) => !knownApplications.has(applicationIdOf(line)))
    .map((line) => `${snapshotsKind}: ${line}`);
};

export const snapshotChanges = (
  before: ResourceLists,
  after: ResourceLists
): readonly string[] => {
  const orphaned = orphanedSnapshots(before, after);
  const appeared = withoutAll(
    after[snapshotsKind] ?? [],
    before[snapshotsKind] ?? []
  ).map((line) => `${snapshotsKind}: ${line}`);
  return [
    ...appeared
      .filter((line) => !orphaned.includes(line))
      .map((line) => `new, of an application that existed before: ${line}`),
    ...withoutAll(before[snapshotsKind] ?? [], after[snapshotsKind] ?? []).map(
      (line) => `gone: ${snapshotsKind}: ${line}`
    ),
  ];
};
