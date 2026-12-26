import type {
  AccountContents,
  FakeWorker,
  FakeWorkflow,
} from "./account-contents.ts";
import { fakeAccountOf, resourceLines } from "./account.ts";
import type { FakeAccount, FakeAccountShape } from "./account.ts";
import { accept, decline, refusals } from "./answers.ts";
import { bucketRoutes } from "./bucket-routes.ts";
import { containerRoutes } from "./container-routes.ts";
import { databaseRoutes } from "./database-routes.ts";
import { registryLoginIn } from "./registry-password.ts";
import {
  catalogRoute,
  declineRegistryLogin,
  manifestRoutes,
} from "./registry-routes.ts";
import type { ChangeKind, Route } from "./route.ts";
import { workerRoutes } from "./worker-routes.ts";
import { workflowRoutes } from "./workflow-routes.ts";

const accountRoutes: readonly Route[] = [
  ...workerRoutes,
  ...workflowRoutes,
  ...containerRoutes,
  ...databaseRoutes,
  ...bucketRoutes,
];

const fakeToken = "fake-cloudflare-login";

const modelSearchPath =
  /^\/client\/v4\/accounts\/(?<accountId>[^/]+)\/ai\/models\/search$/u;

const accountPath =
  /^\/client\/v4\/accounts(?:\/(?<accountId>[^/]+)\/(?<rest>.+))?$/u;
const manifestPath =
  /^\/v2\/(?<accountId>[^/]+)\/(?<repository>[^/]+)\/manifests\/(?<tag>[^/]+)$/u;

const bodyOf = async (request: Request): Promise<unknown> => {
  const text = await request.text();
  return text === "" ? undefined : JSON.parse(text);
};

const listAccounts = (accounts: readonly FakeAccount[]) =>
  accept(
    accounts.map(({ id, name }) => ({ id, name, type: "standard" })),
    {
      page: 1,
      per_page: 20,
      total_pages: 1,
      count: accounts.length,
      total_count: accounts.length,
    }
  );

export const createFakeCloudflare = (
  shapes: readonly FakeAccountShape[],
  { modelToken }: { readonly modelToken?: string } = {}
) => {
  const accounts = shapes.map(fakeAccountOf);
  const changes: string[] = [];
  const refusedKinds = new Set<ChangeKind>();
  let changeLimit = Number.POSITIVE_INFINITY;

  const accountNamed = (name: string) => {
    const account = accounts.find((candidate) => candidate.name === name);
    if (account === undefined) {
      throw new Error(`The fake Cloudflare has no account "${name}"`);
    }
    return account;
  };

  const runRoute = async (
    {
      routes,
      account,
      path,
    }: {
      readonly routes: readonly Route[];
      readonly account: FakeAccount;
      readonly path: string;
    },
    request: Request,
    declineChange: () => Response
  ) => {
    const route = routes.find(
      (candidate) =>
        candidate.method === request.method && candidate.path.test(path)
    );
    if (route === undefined) {
      return decline(refusals.noRoute);
    }
    const call = {
      account,
      url: new URL(request.url),
      reference: decodeURIComponent(
        path.match(route.path)?.groups?.["reference"] ?? ""
      ),
      body: await bodyOf(request),
    };
    if (!("changes" in route)) {
      return route.answer(call);
    }
    if (refusedKinds.has(route.changes)) {
      return declineChange();
    }
    return route.answer({
      ...call,
      change: (resource, contents) => {
        account.contents = contents;
        changes.push(`${route.changes} ${resource}`);
      },
    });
  };

  const isModelSearch = (request: Request) => {
    const { pathname } = new URL(request.url);
    const accountId = pathname.match(modelSearchPath)?.groups?.["accountId"];
    return accounts.some(({ id }) => id === accountId);
  };

  const answerModelSearch = (request: Request) =>
    modelToken !== undefined &&
    request.headers.get("Authorization") === `Bearer ${modelToken}`
      ? accept([])
      : decline(refusals.wrongModelToken);

  const answerApi = (request: Request) => {
    if (isModelSearch(request)) {
      return answerModelSearch(request);
    }
    if (request.headers.get("Authorization") !== `Bearer ${fakeToken}`) {
      return decline(refusals.wrongToken);
    }
    const { accountId, rest } =
      new URL(request.url).pathname.match(accountPath)?.groups ?? {};
    if (accountId === undefined || rest === undefined) {
      return new URL(request.url).pathname === "/client/v4/accounts"
        ? listAccounts(accounts)
        : decline(refusals.noRoute);
    }
    const account = accounts.find(({ id }) => id === accountId);
    return account === undefined
      ? decline(refusals.noPermission)
      : runRoute({ routes: accountRoutes, account, path: rest }, request, () =>
          decline(refusals.noPermission)
        );
  };

  const answerRegistry = (request: Request) => {
    const { pathname } = new URL(request.url);
    const login = registryLoginIn(request.headers.get("Authorization"));
    const account = accounts.find(({ id }) => id === login?.accountId);
    const needed = request.method === "DELETE" ? "push" : "pull";
    if (account === undefined || !login?.permissions.includes(needed)) {
      return declineRegistryLogin();
    }
    if (pathname === "/v2/_catalog") {
      return runRoute(
        { routes: [catalogRoute], account, path: "_catalog" },
        request,
        declineRegistryLogin
      );
    }
    const manifest = pathname.match(manifestPath)?.groups;
    return manifest?.["accountId"] === account.id
      ? runRoute(
          {
            routes: manifestRoutes,
            account,
            path: `${manifest["repository"]}/${manifest["tag"]}`,
          },
          request,
          declineRegistryLogin
        )
      : declineRegistryLogin();
  };

  const answersByHost: Readonly<
    Record<string, (request: Request) => Promise<Response> | Response>
  > = {
    "api.cloudflare.com": answerApi,
    "registry.cloudflare.com": answerRegistry,
  };

  return {
    token: fakeToken,
    changes: changes as readonly string[],
    accountIdOf: (name: string) => accountNamed(name).id,
    resourcesOf: (name: string) => resourceLines(accountNamed(name)),
    imagesOf: (name: string) => accountNamed(name).contents.images,
    workerOf: (name: string, workerName: string) =>
      accountNamed(name).contents.workers.find(
        (worker) => worker.name === workerName
      ),
    putWorker: (name: string, worker: FakeWorker) => {
      const account = accountNamed(name);
      account.contents = {
        ...account.contents,
        workers: [
          ...account.contents.workers.filter(
            (other) => other.name !== worker.name
          ),
          worker,
        ],
      };
    },
    putWorkflows: (name: string, workflows: readonly FakeWorkflow[]) => {
      const account = accountNamed(name);
      const names = new Set(workflows.map((workflow) => workflow.name));
      account.contents = {
        ...account.contents,
        workflows: [
          ...account.contents.workflows.filter(
            (workflow) => !names.has(workflow.name)
          ),
          ...workflows,
        ],
      };
    },
    changeContents: (
      name: string,
      change: (contents: AccountContents) => AccountContents
    ) => {
      const account = accountNamed(name);
      account.contents = change(account.contents);
    },
    migrateDatabase: (name: string, databaseId: string) => {
      const account = accountNamed(name);
      account.contents = {
        ...account.contents,
        databases: account.contents.databases.map((database) =>
          database.id === databaseId ? { owners: 0, ...database } : database
        ),
      };
    },
    refuse: (kind: ChangeKind) => {
      refusedKinds.add(kind);
    },
    allow: (kind: ChangeKind) => {
      refusedKinds.delete(kind);
    },
    stopAfterChanges: (count: number) => {
      changeLimit = changes.length + count;
    },
    continueAgain: () => {
      changeLimit = Number.POSITIVE_INFINITY;
    },
    fetch: async (
      input: Request | URL | string,
      init?: RequestInit
    ): Promise<Response> => {
      const request = new Request(input, init);
      const answer = answersByHost[new URL(request.url).hostname];
      if (answer === undefined || changes.length >= changeLimit) {
        throw new TypeError("fetch failed");
      }
      return await answer(request);
    },
  };
};
