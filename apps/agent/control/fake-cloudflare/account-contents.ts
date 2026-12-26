import { fakeId, fakeUuid } from "./fake-ids.ts";

export type WorkerBinding = Readonly<Record<string, unknown>> & {
  readonly name: string;
  readonly type: string;
};

export interface FakeDurableClass {
  readonly className: string;
  readonly namespaceId: string;
}

export interface FakeWorker {
  readonly name: string;
  readonly bindings: readonly WorkerBinding[];
  readonly durableClasses: readonly FakeDurableClass[];
  readonly containers: readonly unknown[];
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

export interface FakeImage {
  readonly repository: string;
  readonly tag: string;
}

export interface FakeDatabase {
  readonly id: string;
  readonly name: string;
  readonly sizeBytes: number;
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
  readonly images: readonly FakeImage[];
  readonly databases: readonly FakeDatabase[];
  readonly buckets: readonly string[];
  readonly files: readonly FakeFile[];
}

export const noContents: AccountContents = {
  workers: [],
  workflows: [],
  containerApplications: [],
  images: [],
  databases: [],
  buckets: [],
  files: [],
};

export const contentsTogether = (
  parts: readonly Partial<AccountContents>[]
): AccountContents => ({
  workers: parts.flatMap(({ workers = [] }) => workers),
  workflows: parts.flatMap(({ workflows = [] }) => workflows),
  containerApplications: parts.flatMap(
    ({ containerApplications = [] }) => containerApplications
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
}

export const instanceContents = ({
  name,
  workerName = `${name}-agent`,
  files = 0,
  runningJobs = 0,
  runningMachines = 0,
  imageTags = ["wrangler-first"],
}: InstanceShape): AccountContents => {
  const workflowName = `${name}-background-job`;
  const databaseName = `${name}-directory`;
  const databaseId = fakeUuid(databaseName);
  const bucket = `${name}-files`;
  const applicationName = `${workerName}-ownercomputer`;
  const repository = `${applicationName}-chrome`;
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
        containers: [
          {
            class_name: "OwnerComputer",
            name: applicationName,
            images: {
              chrome: `registry.cloudflare.com/<account>/${repository}@sha256:${fakeId(`${repository}/${imageTags.at(-1)}`)}`,
            },
          },
        ],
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
    images: imageTags.map((tag) => ({ repository, tag })),
    databases: [{ id: databaseId, name: databaseName, sizeBytes: 131_072 }],
    buckets: [bucket],
    files: Array.from({ length: files }, (_, index) => ({
      bucket,
      key: `owners/first owner/${index}/note + ü.txt`,
      sizeBytes: 7,
    })),
  };
};
