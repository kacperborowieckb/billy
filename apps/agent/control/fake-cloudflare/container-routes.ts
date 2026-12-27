import type { FakeContainerApplication } from "./account-contents.ts";
import type { FakeAccount } from "./account.ts";
import {
  accept,
  answerJson,
  decline,
  numberParameter,
  refusals,
} from "./answers.ts";
import { registryPasswordOf } from "./registry-password.ts";
import { whenFound } from "./route.ts";
import type { ChangeCall, Route, RouteCall } from "./route.ts";

const shownApplication = (
  account: FakeAccount,
  { id, name, runningMachines }: FakeContainerApplication
) => ({
  id,
  account_id: account.id,
  name,
  scheduling_policy: "durable_object",
  durable_objects: { namespace_id: id },
  configuration: {},
  health: { instances: { active: runningMachines, starting: 0 } },
});

const withApplication = whenFound(
  ({ account, reference }) =>
    account.contents.containerApplications.find(({ id }) => id === reference),
  () => decline(refusals.applicationMissing)
);

const withSnapshot = whenFound(
  ({ account, reference }) =>
    account.contents.machineSnapshots.find(({ id }) => id === reference),
  () => decline(refusals.snapshotMissing)
);

const listSnapshots = ({ account, url }: RouteCall) => {
  const { machineSnapshots } = account.contents;
  const perPage = numberParameter(url, "per_page", 100);
  const start = numberParameter(url, "page_token", 0);
  const end = start + perPage;
  return accept(
    machineSnapshots.slice(start, end).map(({ id, applicationId }) => ({
      id,
      application_id: applicationId,
      snapshot_type: "rootfs",
    })),
    {
      per_page: perPage,
      ...(end < machineSnapshots.length
        ? { next_page_token: String(end) }
        : {}),
    }
  );
};

const permissionsIn = (body: unknown): readonly string[] =>
  (body as { readonly permissions: readonly string[] }).permissions;

export const containerRoutes: readonly Route[] = [
  {
    method: "GET",
    path: /^containers\/applications$/u,
    answer: ({ account }) =>
      accept(
        account.contents.containerApplications.map((application) =>
          shownApplication(account, application)
        ),
        {}
      ),
  },
  {
    method: "GET",
    path: /^containers\/applications\/(?<reference>[^/]+)$/u,
    answer: withApplication((application, { account }) =>
      accept(shownApplication(account, application))
    ),
  },
  {
    method: "DELETE",
    path: /^containers\/applications\/(?<reference>[^/]+)$/u,
    changes: "container-application",
    answer: withApplication(
      ({ id, name }, { account: { contents }, change }: ChangeCall) => {
        change(name, {
          ...contents,
          containerApplications: contents.containerApplications.filter(
            (application) => application.id !== id
          ),
        });
        return accept({
          message: `Application ${id} has been deleted. It might take a while for all the app instances to completely shutdown.`,
        });
      }
    ),
  },
  {
    method: "GET",
    path: /^containers\/snapshots$/u,
    answer: listSnapshots,
  },
  {
    method: "DELETE",
    path: /^containers\/snapshots\/(?<reference>[^/]+)$/u,
    changes: "machine-snapshot",
    answer: withSnapshot(
      ({ id }, { account: { contents }, change }: ChangeCall) => {
        change(id, {
          ...contents,
          machineSnapshots: contents.machineSnapshots.filter(
            (snapshot) => snapshot.id !== id
          ),
        });
        return accept({ id, bytes_reclaimed: 610_228_586 });
      }
    ),
  },
  {
    method: "POST",
    path: /^containers\/registries\/registry\.cloudflare\.com\/credentials$/u,
    answer: ({ account, body }: RouteCall) =>
      answerJson(
        {
          success: true,
          result: {
            account_id: account.id,
            registry_host: "registry.cloudflare.com",
            username: "v1",
            password: registryPasswordOf(account.id, permissionsIn(body)),
          },
          messages: [],
          errors: [],
        },
        201
      ),
  },
];
