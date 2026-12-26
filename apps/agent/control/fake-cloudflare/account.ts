import { contentsTogether } from "./account-contents.ts";
import type { AccountContents } from "./account-contents.ts";
import { fakeId } from "./fake-ids.ts";

export interface FakeAccountShape {
  readonly name: string;
  readonly contents?: readonly Partial<AccountContents>[];
  readonly hasWorkersPaid?: boolean;
  readonly hasR2?: boolean;
  readonly subdomain?: string | null;
}

export interface FakeAccount {
  readonly id: string;
  readonly name: string;
  readonly hasWorkersPaid: boolean;
  readonly hasR2: boolean;
  readonly subdomain: string | null;
  contents: AccountContents;
}

export const fakeAccountOf = ({
  name,
  contents = [],
  hasWorkersPaid = true,
  hasR2 = true,
  subdomain = "fake-operator",
}: FakeAccountShape): FakeAccount => ({
  id: fakeId(`account ${name}`),
  name,
  hasWorkersPaid,
  hasR2,
  subdomain,
  contents: contentsTogether(contents),
});

const machineLines = (name: string, count: number) =>
  Array.from({ length: count }, () => `running machine of ${name}`);

export const resourceLines = ({ contents }: FakeAccount) =>
  [
    ...contents.workers.flatMap(({ name, durableClasses }) => [
      `worker ${name}`,
      ...durableClasses.map(
        ({ className }) => `namespace ${name}_${className}`
      ),
    ]),
    ...contents.workflows.flatMap(({ name, runningJobs }) => [
      `workflow ${name}`,
      ...Array.from({ length: runningJobs }, () => `running job of ${name}`),
    ]),
    ...contents.containerApplications.flatMap(({ name, runningMachines }) => [
      `container-application ${name}`,
      ...machineLines(name, runningMachines),
    ]),
    ...contents.machineSnapshots.map(({ id }) => `machine-snapshot ${id}`),
    ...contents.images.map(
      ({ repository, tag }) => `image ${repository}:${tag}`
    ),
    ...contents.databases.map(({ name }) => `d1-database ${name}`),
    ...contents.buckets.map((name) => `r2-bucket ${name}`),
    ...contents.files.map(({ bucket, key }) => `r2-file ${bucket}/${key}`),
  ].toSorted();
