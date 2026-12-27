import type { FakeWorker, FakeWorkerContainer } from "./account-contents.ts";
import type { FakeAccount } from "./account.ts";
import { accept, decline, pageOf, refusals } from "./answers.ts";
import { fakeId, fakeUuid } from "./fake-ids.ts";
import { digestOf } from "./image-reference.ts";
import { whenFound } from "./route.ts";
import type { ChangeCall, Route } from "./route.ts";
import { unprovenRefusals } from "./unproven-answers.ts";

const withWorker = whenFound(
  ({ account, reference }) =>
    account.contents.workers.find(({ name }) => name === reference),
  () => decline(refusals.workerMissing)
);

const workersThatUse = (account: FakeAccount, workerName: string) =>
  account.contents.workers
    .filter(({ bindings }) =>
      bindings.some(
        ({ type, service }) => type === "service" && service === workerName
      )
    )
    .map(({ name }) => `'${name}'`);

const deleteWorker = withWorker(({ name }, { account, change }: ChangeCall) => {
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

const secretNameIn = (body: unknown) =>
  (body as { readonly name: string }).name;

const withNewSecret = (worker: FakeWorker, secret: string): FakeWorker => ({
  ...worker,
  bindings: [
    ...worker.bindings.filter(({ name }) => name !== secret),
    { name: secret, type: "secret_text" },
  ],
  deployments: (worker.deployments ?? 1) + 1,
});

const setSecret = withWorker(
  ({ name }, { account, body, change }: ChangeCall) => {
    const secret = secretNameIn(body);
    change(`${secret} of ${name}`, {
      ...account.contents,
      workers: account.contents.workers.map((worker) =>
        worker.name === name ? withNewSecret(worker, secret) : worker
      ),
    });
    return accept({ name: secret, type: "secret_text" });
  }
);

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

const shownContainer = (
  account: FakeAccount,
  { applicationName, image }: FakeWorkerContainer
) => ({
  class_name: "OwnerComputer",
  name: applicationName,
  ...(image === undefined
    ? {}
    : {
        images: {
          chrome: `registry.cloudflare.com/${account.id}/${image.repository}@${digestOf(image)}`,
        },
      }),
});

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
    path: /^workers\/scripts\/(?<reference>[^/]+)\/settings$/u,
    answer: withWorker(({ bindings, runtimeSettings = {} }) =>
      accept({
        bindings,
        logpush: false,
        placement: {},
        tail_consumers: null,
        ...runtimeSettings,
      })
    ),
  },
  {
    method: "GET",
    path: /^workers\/scripts\/(?<reference>[^/]+)\/versions$/u,
    answer: withWorker(({ name, deployments = 1, undeployedVersions = 0 }) => {
      const uploaded = deployments + undeployedVersions;
      return accept({
        items: Array.from({ length: uploaded }, (_, index) => ({
          id: fakeUuid(`${name} version ${uploaded - index}`),
          number: uploaded - index,
        })),
      });
    }),
  },
  {
    method: "GET",
    path: /^workers\/scripts\/(?<reference>[^/]+)\/deployments$/u,
    answer: withWorker(({ name, deployments = 1 }) =>
      accept({
        deployments: Array.from({ length: deployments }, (_, index) => ({
          id: fakeId(`${name} deployment ${deployments - index}`),
          versions: [
            {
              version_id: fakeUuid(`${name} version ${deployments - index}`),
              percentage: 100,
            },
          ],
        })),
      })
    ),
  },
  {
    method: "GET",
    path: /^workers\/scripts\/(?<reference>[^/]+)\/subdomain$/u,
    answer: withWorker(({ hasTriggers = true, hasPreviewUrls = false }) =>
      accept({ enabled: hasTriggers, previews_enabled: hasPreviewUrls })
    ),
  },
  {
    method: "GET",
    path: /^workers\/scripts\/(?<reference>[^/]+)\/schedules$/u,
    answer: withWorker(({ hasTriggers = true, crons = ["23 * * * *"] }) =>
      accept({ schedules: hasTriggers ? crons.map((cron) => ({ cron })) : [] })
    ),
  },
  {
    method: "GET",
    path: /^workers\/services\/(?<reference>[^/]+)$/u,
    answer: withWorker((worker, { account }) =>
      accept({
        id: worker.name,
        default_environment: {
          environment: "production",
          script: {
            id: worker.name,
            tag: fakeId(worker.name),
            last_deployed_from: "wrangler",
            ...(worker.container === undefined
              ? {}
              : { containers: [shownContainer(account, worker.container)] }),
          },
        },
      })
    ),
  },
  {
    method: "DELETE",
    path: /^workers\/scripts\/(?<reference>[^/]+)$/u,
    changes: "worker",
    answer: deleteWorker,
  },
  {
    method: "PUT",
    path: /^workers\/scripts\/(?<reference>[^/]+)\/secrets$/u,
    changes: "worker-secret",
    answer: setSecret,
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
