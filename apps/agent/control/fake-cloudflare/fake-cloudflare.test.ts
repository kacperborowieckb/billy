import { describe, expect, it } from "vitest";

import { instanceContents } from "./account-contents.ts";
import { createFakeCloudflare } from "./fake-cloudflare.ts";

const api = "https://api.cloudflare.com/client/v4";
const registry = "https://registry.cloudflare.com/v2";

const foreignContents = {
  buckets: ["billy-photos"],
  files: [{ bucket: "billy-photos", key: "holiday.png", sizeBytes: 10 }],
  databases: [{ id: "shop-id", name: "shop", sizeBytes: 1 }],
};

const billy = instanceContents({
  name: "billy",
  files: 3,
  runningJobs: 1,
  runningMachines: 1,
  imageTags: ["wrangler-first", "wrangler-second"],
});
const billyFileKeys = billy.files.map(({ key }) => key);
const secondBilly = instanceContents({
  name: "billy-2",
  files: 1,
  runningJobs: 1,
});

interface CredentialsAnswer {
  readonly result: { readonly username: string; readonly password: string };
}

interface PageAnswer {
  readonly result: readonly unknown[];
  readonly result_info?: { readonly cursor: string };
}

const accountWithTwoInstances = () => {
  const cloudflare = createFakeCloudflare([
    {
      name: "Home",
      contents: [billy, secondBilly, foreignContents],
    },
  ]);
  const accountId = cloudflare.accountIdOf("Home");
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await cloudflare.fetch(
      `${api}/accounts/${accountId}/${path}`,
      {
        method,
        headers: { Authorization: `Bearer ${cloudflare.token}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }
    );
    return { status: response.status, body: await response.json() };
  };
  const registryCall = async (
    method: string,
    path: string,
    permissions: readonly string[]
  ) => {
    const answer = await call(
      "POST",
      "containers/registries/registry.cloudflare.com/credentials",
      { expiration_minutes: 5, permissions }
    );
    const { result } = answer.body as CredentialsAnswer;
    const login = `${result.username}:${result.password}`;
    return await cloudflare.fetch(`${registry}/${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(login).toString("base64")}`,
      },
    });
  };
  return { cloudflare, accountId, call, registryCall };
};

const refusalOf = (status: number, code: number) => ({
  status,
  body: { success: false, errors: [{ code }], result: null },
});

const manifestOf = (accountId: string, tag: string) =>
  `${accountId}/billy-agent-ownercomputer-chrome/manifests/${tag}`;

describe("the fake Cloudflare API", () => {
  it("keeps all parts except the Durable Objects when a Worker is deleted", async () => {
    const { cloudflare, call } = accountWithTwoInstances();
    const before = cloudflare.resourcesOf("Home");

    expect(await call("DELETE", "workers/scripts/billy-agent")).toMatchObject({
      status: 200,
    });

    const gone = before.filter(
      (line) => !cloudflare.resourcesOf("Home").includes(line)
    );
    expect(gone).toEqual([
      "namespace billy-agent_McpHub",
      "namespace billy-agent_OwnerComputer",
      "namespace billy-agent_PersonalAgent",
      "running job of billy-background-job",
      "worker billy-agent",
    ]);
    expect(await call("GET", "workflows/billy-background-job")).toMatchObject({
      body: { result: { script_deleted: true, instances: { running: 0 } } },
    });
  });

  it("names each part of an Instance in the answers about its Worker", async () => {
    const { accountId, call } = accountWithTwoInstances();

    const settings = await call("GET", "workers/scripts/billy-agent/settings");
    expect(settings.body).toMatchObject({
      result: {
        bindings: expect.arrayContaining([
          expect.objectContaining({ workflow_name: "billy-background-job" }),
          expect.objectContaining({ bucket_name: "billy-files" }),
          expect.objectContaining({ name: "DIRECTORY", type: "d1" }),
          { name: "OPERATOR_TOKEN", type: "secret_text" },
        ]),
      },
    });
    const service = await call("GET", "workers/services/billy-agent");
    expect(service.body).toMatchObject({
      result: {
        default_environment: {
          script: {
            containers: [
              {
                name: "billy-agent-ownercomputer",
                images: {
                  chrome: expect.stringContaining(
                    `registry.cloudflare.com/${accountId}/billy-agent-ownercomputer-chrome@sha256:`
                  ),
                },
              },
            ],
          },
        },
      },
    });
  });

  it("removes one Instance completely and leaves the similar one and foreign resources", async () => {
    const { cloudflare, accountId, call, registryCall } =
      accountWithTwoInstances();

    await call("DELETE", "workers/scripts/billy-agent");
    await call("DELETE", "workflows/billy-background-job");
    await call("DELETE", "containers/snapshots/billy-snapshot-0");
    await call(
      "DELETE",
      `containers/applications/${billy.containerApplications[0]?.id}`
    );
    await registryCall("DELETE", manifestOf(accountId, "wrangler-first"), [
      "push",
    ]);
    await registryCall("DELETE", manifestOf(accountId, "wrangler-second"), [
      "push",
    ]);
    await call("DELETE", `d1/database/${billy.databases[0]?.id}`);
    await call("DELETE", "r2/buckets/billy-files/objects", billyFileKeys);
    await call("DELETE", "r2/buckets/billy-files");

    expect(cloudflare.changes).toEqual([
      "worker billy-agent",
      "workflow billy-background-job",
      "machine-snapshot billy-snapshot-0",
      "container-application billy-agent-ownercomputer",
      "image billy-agent-ownercomputer-chrome:wrangler-first",
      "image billy-agent-ownercomputer-chrome:wrangler-second",
      "d1-database billy-directory",
      "r2-files billy-files",
      "r2-bucket billy-files",
    ]);
    const others = createFakeCloudflare([
      {
        name: "Home",
        contents: [secondBilly, foreignContents],
      },
    ]);
    expect(cloudflare.resourcesOf("Home")).toEqual(others.resourcesOf("Home"));
  });

  it.each([
    ["workers/scripts/none", 10_007],
    ["workflows/none", 10_200],
    ["containers/applications/none", 1609],
    ["containers/snapshots/none", 1000],
    ["d1/database/none", 7404],
    ["r2/buckets/none", 10_006],
  ])("answers 404 to a delete of the missing %s", async (path, code) => {
    const { cloudflare, call } = accountWithTwoInstances();

    expect(await call("DELETE", path)).toMatchObject(refusalOf(404, code));
    expect(cloudflare.changes).toEqual([]);
  });

  it("does not delete a bucket with files, and one call takes at most 1000 keys", async () => {
    const { call } = accountWithTwoInstances();

    expect(await call("DELETE", "r2/buckets/billy-files")).toMatchObject(
      refusalOf(409, 10_008)
    );
    expect(
      await call(
        "DELETE",
        "r2/buckets/billy-files/objects",
        Array.from({ length: 1001 }, (_, index) => `${index}`)
      )
    ).toMatchObject(refusalOf(400, 10_027));
  });

  it("deletes the files that exist and reports the missing key with status 200", async () => {
    const { cloudflare, call } = accountWithTwoInstances();
    expect(
      await call("DELETE", "r2/buckets/billy-files/objects", [
        billyFileKeys[0],
        "missing",
      ])
    ).toMatchObject(refusalOf(200, 10_007));
    expect(
      cloudflare
        .resourcesOf("Home")
        .filter((line) => line.startsWith("r2-file billy-files/"))
    ).toHaveLength(2);
  });

  it("gives the files in pages", async () => {
    const { call } = accountWithTwoInstances();
    const path = "r2/buckets/billy-files/objects?per_page=2";

    const first = await call("GET", path);
    const firstPage = first.body as PageAnswer;
    const second = await call(
      "GET",
      `${path}&cursor=${firstPage.result_info?.cursor}`
    );
    const secondPage = second.body as PageAnswer;

    expect(firstPage.result).toHaveLength(2);
    expect(secondPage.result).toHaveLength(1);
    expect(secondPage).not.toHaveProperty("result_info");
  });

  it("does not delete a Worker that a different Worker uses", async () => {
    const cloudflare = createFakeCloudflare([
      {
        name: "Home",
        contents: [
          instanceContents({ name: "billy" }),
          {
            workers: [
              {
                name: "shop",
                bindings: [
                  { name: "BILLY", type: "service", service: "billy-agent" },
                ],
                durableClasses: [],
              },
            ],
          },
        ],
      },
    ]);
    const response = await cloudflare.fetch(
      `${api}/accounts/${cloudflare.accountIdOf("Home")}/workers/scripts/billy-agent`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${cloudflare.token}` },
      }
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ errors: [{ code: 10_142 }] });
    expect(cloudflare.changes).toEqual([]);
  });

  it("deletes an image only with the push permission", async () => {
    const { cloudflare, accountId, registryCall } = accountWithTwoInstances();
    const manifest = manifestOf(accountId, "wrangler-first");

    const refused = await registryCall("DELETE", manifest, ["pull"]);
    expect(refused.status).toBe(401);
    expect(cloudflare.changes).toEqual([]);

    const deleted = await registryCall("DELETE", manifest, ["push"]);
    expect(deleted.status).toBe(204);
    const missing = await registryCall("HEAD", manifest, ["pull"]);
    expect(missing.status).toBe(404);
  });

  it("gives the images in pages", async () => {
    const { accountId, registryCall } = accountWithTwoInstances();

    const first = await registryCall("GET", "_catalog?tags=true&n=1", ["pull"]);

    expect(await first.json()).toEqual({
      repositories: {
        [`${accountId}/billy-agent-ownercomputer-chrome`]: ["wrangler-first"],
      },
    });
    expect(first.headers.get("Link")).toContain('rel="next"');
  });

  it("stops after a change and continues from the same state", async () => {
    const { cloudflare, call } = accountWithTwoInstances();
    cloudflare.stopAfterChanges(1);

    await call("DELETE", "workers/scripts/billy-agent");
    await expect(
      call("DELETE", "workflows/billy-background-job")
    ).rejects.toThrow("fetch failed");
    expect(cloudflare.changes).toEqual(["worker billy-agent"]);

    cloudflare.continueAgain();
    expect(
      await call("DELETE", "workflows/billy-background-job")
    ).toMatchObject({ status: 200 });
  });

  it("refuses one kind of change until the test allows it", async () => {
    const { cloudflare, call } = accountWithTwoInstances();
    const before = cloudflare.resourcesOf("Home");
    cloudflare.refuse("workflow");

    expect(
      await call("DELETE", "workflows/billy-background-job")
    ).toMatchObject(refusalOf(403, 10_000));
    expect(cloudflare.resourcesOf("Home")).toEqual(before);

    cloudflare.allow("workflow");
    expect(
      await call("DELETE", "workflows/billy-background-job")
    ).toMatchObject({ status: 200 });
  });

  it("shows only the accounts of the login, and only to its token", async () => {
    const cloudflare = createFakeCloudflare([
      { name: "Home" },
      { name: "Work" },
    ]);
    const listed = await cloudflare.fetch(`${api}/accounts`, {
      headers: { Authorization: `Bearer ${cloudflare.token}` },
    });
    expect(await listed.json()).toMatchObject({
      result: [{ name: "Home" }, { name: "Work" }],
    });

    const wrong = await cloudflare.fetch(`${api}/accounts`, {
      headers: { Authorization: "Bearer other" },
    });
    expect(wrong.status).toBe(400);
  });

  it("shows a missing plan, R2 that is off, and a missing subdomain", async () => {
    const cloudflare = createFakeCloudflare([
      { name: "New", hasWorkersPaid: false, hasR2: false, subdomain: null },
    ]);
    const read = async (path: string) => {
      const response = await cloudflare.fetch(
        `${api}/accounts/${cloudflare.accountIdOf("New")}/${path}`,
        { headers: { Authorization: `Bearer ${cloudflare.token}` } }
      );
      return await response.json();
    };

    expect(await read("entitlements")).toMatchObject({
      result: expect.arrayContaining([
        {
          id: "containers.enabled",
          allocation: { value: false, type: "bool" },
        },
        { id: "r2.enabled", allocation: { value: false, type: "bool" } },
      ]),
    });
    expect(await read("r2/buckets")).toMatchObject({
      errors: [{ code: 10_042 }],
    });
    expect(await read("workers/subdomain")).toMatchObject({
      errors: [{ code: 10_007 }],
    });
  });

  it("reaches no other host", async () => {
    const { cloudflare } = accountWithTwoInstances();

    await expect(cloudflare.fetch("https://example.com/")).rejects.toThrow(
      "fetch failed"
    );
  });
});
