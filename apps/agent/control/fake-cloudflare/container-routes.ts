import type { FakeContainerApplication } from "./account-contents.ts";
import type { FakeAccount } from "./account.ts";
import { accept, answerJson, decline, refusals } from "./answers.ts";
import { registryPasswordOf } from "./registry-password.ts";
import type { Route, RouteCall } from "./route.ts";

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

const withApplication =
  (
    answer: (application: FakeContainerApplication, call: RouteCall) => Response
  ) =>
  (call: RouteCall) => {
    const application = call.account.contents.containerApplications.find(
      ({ id }) => id === call.name
    );
    return application === undefined
      ? decline(refusals.applicationMissing)
      : answer(application, call);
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
    path: /^containers\/applications\/(?<name>[^/]+)$/u,
    answer: withApplication((application, { account }) =>
      accept(shownApplication(account, application))
    ),
  },
  {
    method: "DELETE",
    path: /^containers\/applications\/(?<name>[^/]+)$/u,
    changes: "container-application",
    answer: withApplication(
      ({ id, name }, { account: { contents }, change }) => {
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
    method: "POST",
    path: /^containers\/registries\/registry\.cloudflare\.com\/credentials$/u,
    answer: ({ account, body }) =>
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
