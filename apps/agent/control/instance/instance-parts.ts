import { Effect, Option, Schema } from "effect";

import { missingAsNone } from "../cloudflare/cloudflare-api.ts";
import type {
  AccountApi,
  AccountFailure,
} from "../cloudflare/cloudflare-api.ts";
import { deleteImage, listImages } from "../cloudflare/container-registry.ts";
import { countBucketFiles, deleteBucketWithFiles } from "./bucket-files.ts";
import { listContainerApplications } from "./container-application.ts";
import type { InstanceNames } from "./instance-names.ts";
import type { InstanceWorker } from "./instance-worker.ts";
import { counted, sizeText } from "./part-text.ts";

export interface InstancePart {
  readonly label: string;
  readonly details?: string;
  readonly namedOnlyByWorker?: boolean;
  readonly remove: Effect.Effect<void, AccountFailure>;
}

export interface PartReferences {
  readonly databaseIds: readonly (string | undefined)[];
  readonly databaseNames: readonly string[];
  readonly buckets: readonly string[];
  readonly computerNamespaceIds: readonly (string | undefined)[];
}

export const referencesByName = ({
  database,
  bucket,
}: InstanceNames): PartReferences => ({
  databaseIds: [],
  databaseNames: [database],
  buckets: [bucket],
  computerNamespaceIds: [],
});

export const referencesOfWorker = (
  { databaseId, bucket, computerNamespaceId }: InstanceWorker,
  names: InstanceNames
): PartReferences => {
  const byName = referencesByName(names);
  return {
    databaseIds: [databaseId],
    databaseNames: databaseId === undefined ? byName.databaseNames : [],
    buckets: bucket === undefined ? byName.buckets : [bucket],
    computerNamespaceIds: [computerNamespaceId],
  };
};

export const allReferences = (
  first: PartReferences,
  second: PartReferences
): PartReferences => ({
  databaseIds: [...first.databaseIds, ...second.databaseIds],
  databaseNames: [...first.databaseNames, ...second.databaseNames],
  buckets: [...new Set([...first.buckets, ...second.buckets])],
  computerNamespaceIds: [
    ...first.computerNamespaceIds,
    ...second.computerNamespaceIds,
  ],
});

const deleted = (api: AccountApi, kind: string, reference: string) =>
  api
    .change({
      method: "DELETE",
      path: `${kind}/${encodeURIComponent(reference)}`,
    })
    .pipe(missingAsNone, Effect.asVoid);

export const workerPart = (
  api: AccountApi,
  { name }: InstanceWorker
): InstancePart => ({
  label: `Worker ${name}`,
  details: "with its secrets",
  remove: deleted(api, "workers/scripts", name),
});

const NamespaceSchema = Schema.Struct({
  script: Schema.optionalKey(Schema.String),
});

const durableObjectParts = Effect.fnUntraced(function* durableObjectParts(
  api: AccountApi,
  { worker }: InstanceNames
) {
  const namespaces = yield* api.readPages(
    "workers/durable_objects/namespaces",
    NamespaceSchema
  );
  const count = namespaces.filter(({ script }) => script === worker).length;
  return count === 0
    ? []
    : [
        {
          label: `Durable Objects of ${worker}`,
          details: `${counted(count, "namespace")}, with all chats, notes, and sign-ins`,
          remove: Effect.void,
        },
      ];
});

const SnapshotSchema = Schema.Struct({
  id: Schema.String,
  application_id: Schema.String,
});

const listMachineSnapshots = (api: AccountApi) =>
  api.readTokenPages("containers/snapshots", SnapshotSchema);

const deleteSnapshotsOf = Effect.fnUntraced(function* deleteSnapshotsOf(
  api: AccountApi,
  applicationId: string
) {
  const snapshots = yield* listMachineSnapshots(api);
  yield* Effect.forEach(
    snapshots.filter((snapshot) => snapshot.application_id === applicationId),
    ({ id }) => deleted(api, "containers/snapshots", id)
  );
});

const containerApplicationParts = Effect.fnUntraced(
  function* containerApplicationParts(
    api: AccountApi,
    { containerApplication }: InstanceNames,
    { computerNamespaceIds }: PartReferences
  ) {
    const applications = yield* listContainerApplications(api);
    const snapshots = yield* listMachineSnapshots(api);
    return applications
      .filter(
        ({ name, durable_objects: durableObjects }) =>
          name === containerApplication ||
          (durableObjects?.namespace_id !== undefined &&
            computerNamespaceIds.includes(durableObjects.namespace_id))
      )
      .map(({ id, name }) => {
        const { length } = snapshots.filter(
          (snapshot) => snapshot.application_id === id
        );
        return {
          label: `Container application ${name}`,
          details: `with its machines and ${counted(length, "machine snapshot")}`,
          namedOnlyByWorker: name !== containerApplication,
          remove: deleteSnapshotsOf(api, id).pipe(
            Effect.andThen(deleted(api, "containers/applications", id))
          ),
        };
      });
  }
);

const WorkflowSchema = Schema.Struct({
  name: Schema.String,
  script_name: Schema.String,
});

const workflowParts = Effect.fnUntraced(function* workflowParts(
  api: AccountApi,
  { worker }: InstanceNames
) {
  const workflows = yield* api.readPages("workflows", WorkflowSchema);
  return workflows
    .filter(({ script_name: script }) => script === worker)
    .map(({ name }) => ({
      label: `Workflow ${name}`,
      details: "with its jobs",
      remove: deleted(api, "workflows", name),
    }));
});

const DatabaseSchema = Schema.Struct({
  uuid: Schema.String,
  name: Schema.String,
  file_size: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});

const databaseParts = Effect.fnUntraced(function* databaseParts(
  api: AccountApi,
  { database }: InstanceNames,
  { databaseIds, databaseNames }: PartReferences
) {
  const databases = yield* api.readPages("d1/database", DatabaseSchema);
  return databases
    .filter(
      ({ uuid, name }) =>
        databaseIds.includes(uuid) || databaseNames.includes(name)
    )
    .map(({ uuid, name, file_size: size }) => ({
      label: `D1 database ${name}`,
      namedOnlyByWorker: name !== database,
      ...(typeof size === "number" ? { details: sizeText(size) } : {}),
      remove: deleted(api, "d1/database", uuid),
    }));
});

const bucketParts = Effect.fnUntraced(function* bucketParts(
  api: AccountApi,
  names: InstanceNames,
  { buckets }: PartReferences
) {
  const counts = yield* Effect.forEach(buckets, (bucket) =>
    countBucketFiles(api, bucket).pipe(
      Effect.map(Option.map((files) => ({ bucket, ...files })))
    )
  );
  return counts.flatMap(Option.toArray).map(({ bucket, count, sizeBytes }) => ({
    label: `R2 bucket ${bucket}`,
    details: `${counted(count, "file")}, ${sizeText(sizeBytes)}`,
    namedOnlyByWorker: bucket !== names.bucket,
    remove: deleteBucketWithFiles(api, bucket),
  }));
});

const imageParts = Effect.fnUntraced(function* imageParts(
  api: AccountApi,
  { imageRepository }: InstanceNames
) {
  const images = yield* listImages(api, imageRepository);
  return images.map((image) => ({
    label: `Image ${image.repository}:${image.tag}`,
    remove: deleteImage(api, image),
  }));
});

export const findPartsBesideWorker = (
  api: AccountApi,
  names: InstanceNames,
  references: PartReferences
): Effect.Effect<readonly InstancePart[], AccountFailure> =>
  Effect.all(
    [
      durableObjectParts(api, names),
      containerApplicationParts(api, names, references),
      workflowParts(api, names),
      databaseParts(api, names, references),
      bucketParts(api, names, references),
      imageParts(api, names),
    ],
    { concurrency: 3 }
  ).pipe(Effect.map((parts) => parts.flat()));
