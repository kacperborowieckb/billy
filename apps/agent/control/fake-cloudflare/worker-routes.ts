import type { FakeWorker } from "./account-contents.ts";
import type { FakeAccount } from "./account.ts";
import { accept, decline, pageOf, refusals } from "./answers.ts";
import { fakeId } from "./fake-ids.ts";
import type { Route, RouteCall } from "./route.ts";
import { unprovenRefusals } from "./unproven-answers.ts";

const withWorker =
  (answer: (worker: FakeWorker, call: RouteCall) => Response) =>
  (call: RouteCall) => {
    const worker = call.account.contents.workers.find(
      ({ name }) => name === call.name
    );
    return worker === undefined
      ? decline(refusals.workerMissing)
      : answer(worker, call);
  };

const workersThatUse = (account: FakeAccount, workerName: string) =>
  account.contents.workers
    .filter(({ bindings }) =>
      bindings.some(
        ({ type, service }) => type === "service" && service === workerName
      )
    )
    .map(({ name }) => `'${name}'`);

const deleteWorker = withWorker(({ name }, { account, change }) => {
  const users = workersThatUse(account, name);
  if (users.length > 0) {
    return decline({
      status: 400,
      code: 10_142,
      message: `Cannot delete service '${name}' because it is still referenced by service bindings in Workers ${users.join(", ")}. Please remove bindings pointing to it and try again.`,
    });
  }
  const { contents } = account;
  change(name, {
    ...contents,
    workers: contents.workers.filter((worker) => worker.name !== name),
    workflows: contents.workflows.map((workflow) =>
      workflow.workerName === name
        ? { ...workflow, runningJobs: 0, isWorkerDeleted: true }
        : workflow
    ),
  });
  return accept({ id: fakeId(name) });
});

const namespacesOf = ({ contents }: FakeAccount) =>
  contents.workers.flatMap(({ name, durableClasses }) =>
    durableClasses.map(({ className, namespaceId }) => ({
      id: namespaceId,
      name: `${name}_${className}`,
      script: name,
      class: className,
      use_sqlite: true,
    }))
  );

const containersIn = (account: FakeAccount, worker: FakeWorker) =>
  JSON.parse(
    JSON.stringify(worker.containers).replaceAll("<account>", account.id)
  ) as unknown;

const entitlement = (id: string, value: boolean) => ({
  id,
  allocation: { value, type: "bool" },
});

export const workerRoutes: readonly Route[] = [
  {
    method: "GET",
    path: /^workers\/scripts$/u,
    answer: ({ account }) =>
      accept(account.contents.workers.map(({ name }) => ({ id: name }))),
  },
  {
    method: "GET",
    path: /^workers\/scripts\/(?<name>[^/]+)\/settings$/u,
    answer: withWorker(({ bindings }) => accept({ bindings })),
  },
  {
    method: "GET",
    path: /^workers\/services\/(?<name>[^/]+)$/u,
    answer: withWorker((worker, { account }) =>
      accept({
        id: worker.name,
        default_environment: {
          environment: "production",
          script: {
            id: worker.name,
            tag: fakeId(worker.name),
            last_deployed_from: "wrangler",
            ...(worker.containers.length === 0
              ? {}
              : { containers: containersIn(account, worker) }),
          },
        },
      })
    ),
  },
  {
    method: "DELETE",
    path: /^workers\/scripts\/(?<name>[^/]+)$/u,
    changes: "worker",
    answer: deleteWorker,
  },
  {
    method: "GET",
    path: /^workers\/durable_objects\/namespaces$/u,
    answer: ({ account, url }) => {
      const { shown, info } = pageOf(namespacesOf(account), url, 20);
      return accept(shown, info);
    },
  },
  {
    method: "GET",
    path: /^workers\/subdomain$/u,
    answer: ({ account: { subdomain } }) =>
      subdomain === null
        ? decline(unprovenRefusals.subdomainMissing)
        : accept({ subdomain }),
  },
  {
    method: "GET",
    path: /^entitlements$/u,
    answer: ({ account: { hasWorkersPaid, hasR2 } }) =>
      accept([
        entitlement("workers.enabled", true),
        entitlement("containers.enabled", hasWorkersPaid),
        entitlement("r2.enabled", hasR2),
      ]),
  },
];
