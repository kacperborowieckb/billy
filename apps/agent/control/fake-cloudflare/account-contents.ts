import { fakeId, fakeUuid } from "./fake-ids.ts";

export type WorkerBinding = Readonly<Record<string, unknown>> & {
  readonly name: string;
  readonly type: string;
};

export interface FakeDurableClass {
  readonly className: string;
  readonly namespaceId: string;
}

export interface FakeImage {
  readonly repository: string;
  readonly tag: string;
}

export interface FakeWorkerContainer {
  readonly applicationName: string;
  readonly image?: FakeImage;
}

export interface FakeWorker {
  readonly name: string;
  readonly bindings: readonly WorkerBinding[];
  readonly durableClasses: readonly FakeDurableClass[];
  readonly container?: FakeWorkerContainer;
  readonly hasTriggers?: boolean;
  readonly hasPreviewUrls?: boolean;
  readonly crons?: readonly string[];
  readonly runtimeSettings?: Readonly<Record<string, unknown>>;
  readonly deployments?: number;
  readonly undeployedVersions?: number;
}

export interface FakeWorkflow {
  readonly name: string;
  readonly className: string;
  readonly workerName: string;
  readonly runningJobs: number;
  readonly isWorkerDeleted: boolean;
}

export interface FakeContainerApplication {
  readonly id: string;
  readonly name: string;
  readonly runningMachines: number;
}

export interface FakeMachineSnapshot {
  readonly id: string;
  readonly applicationId: string;
}

export interface FakeDatabase {
  readonly id: string;
  readonly name: string;
  readonly sizeBytes: number;
  readonly owners?: number;
}

export interface FakeFile {
  readonly bucket: string;
  readonly key: string;
  readonly sizeBytes: number;
}

export interface AccountContents {
  readonly workers: readonly FakeWorker[];
  readonly workflows: readonly FakeWorkflow[];
  readonly containerApplications: readonly FakeContainerApplication[];
  readonly machineSnapshots: readonly FakeMachineSnapshot[];
  readonly images: readonly FakeImage[];
  readonly databases: readonly FakeDatabase[];
  readonly buckets: readonly string[];
  readonly files: readonly FakeFile[];
}

export const contentsTogether = (
  parts: readonly Partial<AccountContents>[]
): AccountContents => ({
  workers: parts.flatMap(({ workers = [] }) => workers),
  workflows: parts.flatMap(({ workflows = [] }) => workflows),
  containerApplications: parts.flatMap(
    ({ containerApplications = [] }) => containerApplications
  ),
  machineSnapshots: parts.flatMap(
    ({ machineSnapshots = [] }) => machineSnapshots
  ),
  images: parts.flatMap(({ images = [] }) => images),
  databases: parts.flatMap(({ databases = [] }) => databases),
  buckets: parts.flatMap(({ buckets = [] }) => buckets),
  files: parts.flatMap(({ files = [] }) => files),
});

const durableBindings = [
  { name: "PERSONAL_AGENT", className: "PersonalAgent" },
  { name: "MCP_HUB", className: "McpHub" },
  { name: "OWNER_COMPUTER", className: "OwnerComputer" },
];

const secretNames = [
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_WEBHOOK_SECRET",
  "AI_GATEWAY_TOKEN",
  "OPERATOR_TOKEN",
  "MCP_SEALING_KEYS",
  "OWNER_PROOF_TOKEN_KEY",
];

export interface InstanceShape {
  readonly name: string;
  readonly workerName?: string;
  readonly files?: number;
  readonly runningJobs?: number;
  readonly runningMachines?: number;
  readonly imageTags?: readonly string[];
  readonly snapshots?: number;
}

export const instanceContents = ({
  name,
  workerName = `${name}-agent`,
  files = 0,
  runningJobs = 0,
  runningMachines = 0,
  imageTags = ["wrangler-first"],
  snapshots = 1,
}: InstanceShape): AccountContents => {
  const workflowName = `${name}-background-job`;
  const databaseName = `${name}-directory`;
  const databaseId = fakeUuid(databaseName);
  const bucket = `${name}-files`;
  const applicationName = `${workerName}-ownercomputer`;
  const repository = `${applicationName}-chrome`;
  const images = imageTags.map((tag) => ({ repository, tag }));
  const deployedImage = images.at(-1);
  const namespaceIdOf = (className: string) =>
    fakeId(`${workerName}_${className}`);
  return {
    workers: [
      {
        name: workerName,
        bindings: [
          { name: "AI", project: "<catalog>", type: "ai" },
          {
            class_name: "BackgroundJob",
            name: "BACKGROUND_JOBS",
            type: "workflow",
            workflow_name: workflowName,
          },
          {
            database_id: databaseId,
            id: databaseId,
            name: "DIRECTORY",
            type: "d1",
          },
          { bucket_name: bucket, name: "FILES", type: "r2_bucket" },
          ...durableBindings.map((binding) => ({
            class_name: binding.className,
            name: binding.name,
            namespace_id: namespaceIdOf(binding.className),
            type: "durable_object_namespace",
          })),
          ...secretNames.map((secret) => ({
            name: secret,
            type: "secret_text",
          })),
        ],
        durableClasses: durableBindings.map(({ className }) => ({
          className,
          namespaceId: namespaceIdOf(className),
        })),
        ...(deployedImage === undefined
          ? {}
          : { container: { applicationName, image: deployedImage } }),
      },
    ],
    workflows: [
      {
        name: workflowName,
        className: "BackgroundJob",
        workerName,
        runningJobs,
        isWorkerDeleted: false,
      },
    ],
    containerApplications: [
      {
        id: namespaceIdOf("OwnerComputer"),
        name: applicationName,
        runningMachines,
      },
    ],
    machineSnapshots: Array.from({ length: snapshots }, (_, index) => ({
      id: `${name}-snapshot-${index}`,
      applicationId: namespaceIdOf("OwnerComputer"),
    })),
    images,
    databases: [{ id: databaseId, name: databaseName, sizeBytes: 131_072 }],
    buckets: [bucket],
    files: Array.from({ length: files }, (_, index) => ({
      bucket,
      key: `owners/first owner/${index}/note + ü.txt`,
      sizeBytes: 7,
    })),
  };
};
