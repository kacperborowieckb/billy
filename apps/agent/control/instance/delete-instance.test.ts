import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { instanceContents } from "../fake-cloudflare/account-contents.ts";
import type { AccountContents } from "../fake-cloudflare/account-contents.ts";
import { createFakeCloudflare } from "../fake-cloudflare/fake-cloudflare.ts";
import type { ChangeKind } from "../fake-cloudflare/route.ts";
import { deleteInFakeAccount } from "./delete-in-fake-account.ts";

const billy = instanceContents({
  name: "billy",
  files: 1200,
  runningJobs: 1,
  runningMachines: 1,
  imageTags: ["wrangler-first", "wrangler-second"],
  snapshots: 2,
});

const foreignContents: Partial<AccountContents> = {
  workers: [
    { name: "assistant-site", bindings: [], durableClasses: [] },
    { name: "billy", bindings: [], durableClasses: [] },
  ],
  workflows: Array.from({ length: 60 }, (_, index) => ({
    name: `billy-background-job-${index}`,
    className: "BackgroundJob",
    workerName: "shop",
    runningJobs: 0,
    isWorkerDeleted: false,
  })),
  containerApplications: [
    { id: "shop-app", name: "billy-agent-ownercomputer-2", runningMachines: 1 },
  ],
  images: [{ repository: "billy-agent-ownercomputer", tag: "wrangler-first" }],
  databases: Array.from({ length: 60 }, (_, index) => ({
    id: `shop-${index}`,
    name: `billy-directory-${index}`,
    sizeBytes: 1,
  })),
  buckets: ["billy-files-old", "my-billy-files"],
  files: [{ bucket: "billy-files-old", key: "holiday.png", sizeBytes: 10 }],
};

const otherContents = [
  foreignContents,
  instanceContents({ name: "billy-2", files: 1, runningJobs: 1 }),
  instanceContents({ name: "my-billy", files: 1 }),
  instanceContents({ name: "assistant", files: 1 }),
];

const accountWith = (...contents: readonly Partial<AccountContents>[]) =>
  createFakeCloudflare([
    { name: "Home", contents: [...otherContents, ...contents] },
    { name: "Work", contents: [billy] },
  ]);

const resourcesOfOthers = accountWith().resourcesOf("Home");

const resourcesOfBilly = createFakeCloudflare([
  { name: "Home", contents: [billy] },
]).resourcesOf("Home");

const changesOfOneDelete = [
  "worker-secret OPERATOR_TOKEN of billy-agent",
  "worker billy-agent",
  "machine-snapshot billy-snapshot-0",
  "machine-snapshot billy-snapshot-1",
  "container-application billy-agent-ownercomputer",
  "workflow billy-background-job",
  "d1-database billy-directory",
  "r2-files billy-files",
  "r2-files billy-files",
  "r2-bucket billy-files",
  "image billy-agent-ownercomputer-chrome:wrangler-first",
  "image billy-agent-ownercomputer-chrome:wrangler-second",
];

let workFolder = "";
let folder = "";

beforeEach(() => {
  workFolder = mkdtempSync(nodePath.join(tmpdir(), "billy-delete-"));
  folder = nodePath.join(workFolder, "billy");
  mkdirSync(folder);
  writeFileSync(nodePath.join(folder, "operator-token"), "marked-local-token");
});

afterEach(() => {
  rmSync(workFolder, { recursive: true, force: true });
});

const withoutNamespacesAndJobs = (lines: readonly string[]) =>
  lines.filter(
    (line) => !/^(?:namespace|running|r2-file|machine-snapshot) /u.test(line)
  );

const nameOf = (line: string) => line.split(" ")[1] ?? "";

describe("the delete of an Instance", () => {
  it("removes each part of the Instance and nothing else of the account", async () => {
    const cloudflare = accountWith(billy);

    const { isDeleted, output, workerCalls } = await deleteInFakeAccount({
      cloudflare,
      instance: "billy",
      folder,
    });

    expect(isDeleted).toBe(true);
    expect(cloudflare.changes).toEqual(changesOfOneDelete);
    expect(cloudflare.resourcesOf("Home")).toEqual(resourcesOfOthers);
    expect(cloudflare.resourcesOf("Work")).toEqual(resourcesOfBilly);
    expect(existsSync(folder)).toBe(false);
    expect(workerCalls).toEqual([
      "POST https://billy-agent.fake-operator.workers.dev/operator/telegram-webhook/remove",
    ]);
    expect(output).toContain("Removed the webhook of the Telegram bot.");
    expect(output).toContain("https://t.me/BotFather");
  });

  it("shows the account and each part, and changes nothing before the name", async () => {
    const cloudflare = accountWith(billy);
    const before = cloudflare.resourcesOf("Home");

    const { isDeleted, output, changesBeforeName } = await deleteInFakeAccount({
      cloudflare,
      instance: "billy",
      folder,
      typedName: "Billy",
    });

    expect(isDeleted).toBe(false);
    expect(changesBeforeName).toEqual([]);
    expect(cloudflare.changes).toEqual([]);
    expect(cloudflare.resourcesOf("Home")).toEqual(before);
    expect(existsSync(folder)).toBe(true);
    expect(output).toContain("Cloudflare account: Home");
    expect(output).toContain("R2 bucket billy-files (1200 files, 8 KB)");
    expect(output).toContain("D1 database billy-directory (128 KB)");
    expect(output).toContain("with its machines and 2 machine snapshots");
    expect(output).toContain(folder);
    for (const line of withoutNamespacesAndJobs(resourcesOfBilly)) {
      expect(output).toContain(nameOf(line));
    }
  });

  it.each(
    changesOfOneDelete
      .map((change, index) => ({ change, stop: index }))
      .slice(1)
  )(
    "finishes on the next run after a stop before '$change' ($stop)",
    async ({ stop }) => {
      const cloudflare = accountWith(billy);
      cloudflare.stopAfterChanges(stop);

      const stopped = await deleteInFakeAccount({
        cloudflare,
        instance: "billy",
        folder,
      });
      expect(stopped.isDeleted).toBe(false);
      expect(stopped.output).toContain("Run the same command again.");
      expect(existsSync(folder)).toBe(true);

      cloudflare.continueAgain();
      rmSync(folder, { recursive: true });
      const continued = await deleteInFakeAccount({
        cloudflare,
        instance: "billy",
        folder,
      });
      expect(continued.isDeleted).toBe(true);
      expect(cloudflare.resourcesOf("Home")).toEqual(resourcesOfOthers);
    }
  );

  it.each<{ kind: ChangeKind; left: readonly string[] }>([
    { kind: "worker", left: ["Worker billy-agent", "R2 bucket billy-files"] },
    {
      kind: "container-application",
      left: ["Container application billy-agent-ownercomputer"],
    },
    {
      kind: "machine-snapshot",
      left: [
        "Container application billy-agent-ownercomputer (with its machines and 2 machine snapshots)",
      ],
    },
    { kind: "workflow", left: ["Workflow billy-background-job"] },
    { kind: "d1-database", left: ["D1 database billy-directory"] },
    { kind: "r2-files", left: ["R2 bucket billy-files (1200 files"] },
    { kind: "r2-bucket", left: ["R2 bucket billy-files (0 files"] },
    {
      kind: "image",
      left: [
        "Image billy-agent-ownercomputer-chrome:wrangler-first",
        "Image billy-agent-ownercomputer-chrome:wrangler-second",
      ],
    },
  ])(
    "names what is left when Cloudflare refuses the delete of $kind",
    async ({ kind, left }) => {
      const cloudflare = accountWith(billy);
      cloudflare.refuse(kind);

      const refused = await deleteInFakeAccount({
        cloudflare,
        instance: "billy",
        folder,
      });

      expect(refused.isDeleted).toBe(false);
      const [, leftLines = ""] = refused.output.split("This is left");
      for (const part of left) {
        expect(leftLines).toContain(part);
      }
      expect(refused.output).not.toContain("is deleted. The account");

      cloudflare.allow(kind);
      const again = await deleteInFakeAccount({
        cloudflare,
        instance: "billy",
        folder,
      });
      expect(again.isDeleted).toBe(true);
      expect(cloudflare.resourcesOf("Home")).toEqual(resourcesOfOthers);
    }
  );

  it("deletes no other part when the Worker stays", async () => {
    const cloudflare = accountWith(billy);
    cloudflare.refuse("worker");

    await deleteInFakeAccount({ cloudflare, instance: "billy", folder });

    expect(cloudflare.changes).toEqual([
      "worker-secret OPERATOR_TOKEN of billy-agent",
    ]);
  });

  it("says that the webhook stays when the Worker does not remove it, and deletes the rest", async () => {
    const cloudflare = accountWith(billy);

    const { isDeleted, output } = await deleteInFakeAccount({
      cloudflare,
      instance: "billy",
      folder,
      workerAnswer: { status: 502, body: { error: "Telegram" } },
    });

    expect(isDeleted).toBe(true);
    expect(output).toContain("Could not remove the webhook");
  });

  it("waits until the Worker uses the new Operator token", async () => {
    const { output, workerCalls } = await deleteInFakeAccount({
      cloudflare: accountWith(billy),
      instance: "billy",
      folder,
      callsWithOldToken: 3,
    });

    expect(workerCalls).toHaveLength(4);
    expect(output).toContain("Removed the webhook of the Telegram bot.");
  });

  it("goes on after a Worker that never uses the new Operator token", async () => {
    const { isDeleted, output } = await deleteInFakeAccount({
      cloudflare: accountWith(billy),
      instance: "billy",
      folder,
      callsWithOldToken: 1000,
    });

    expect(isDeleted).toBe(true);
    expect(output).toContain("Could not remove the webhook");
  });

  it("names a database with the name of the Instance that its Worker does not use, and deletes it only after a new confirmation", async () => {
    const unused = { id: "unused", name: "billy-directory", sizeBytes: 1 };
    const cloudflare = accountWith(
      { databases: [unused] },
      {
        ...billy,
        databases: billy.databases.map((database) => ({
          ...database,
          name: "renamed-directory",
        })),
      }
    );
    const run = () =>
      deleteInFakeAccount({ cloudflare, instance: "billy", folder });

    const first = await run();
    expect(first.isDeleted).toBe(false);
    expect(first.output.split("This is left")[1]).toContain(
      "D1 database billy-directory"
    );
    expect(cloudflare.changes).not.toContain("d1-database billy-directory");

    const second = await run();
    expect(second.isDeleted).toBe(true);
    expect(cloudflare.resourcesOf("Home")).toEqual(resourcesOfOthers);
  });

  it("deletes the Instance with the old names only when its name is given", async () => {
    const cloudflare = accountWith(billy);

    await deleteInFakeAccount({
      cloudflare,
      instance: "assistant",
      folder: nodePath.join(workFolder, "assistant"),
    });

    const resources = cloudflare.resourcesOf("Home");
    expect(resources).toContain("worker assistant-site");
    expect(resources).toContain("worker billy-agent");
    expect(
      resources.filter((line) => /assistant-(?!site)/u.test(line))
    ).toEqual([]);
    expect(existsSync(folder)).toBe(true);
  });

  it("deletes an Instance from before the webhook route and says what to do with its bot", async () => {
    const cloudflare = accountWith();

    const { isDeleted, output } = await deleteInFakeAccount({
      cloudflare,
      instance: "assistant",
      folder: nodePath.join(workFolder, "assistant"),
      workerAnswer: { status: 404, body: "Not Found" },
    });

    expect(isDeleted).toBe(true);
    expect(output).toContain("Could not remove the webhook");
    expect(output).toContain("answer yes when it asks to move the bot");
    expect(output).toContain("delete the bot in BotFather");
    expect(cloudflare.resourcesOf("Home")).toContain("worker assistant-site");
  });

  describe("with names that only the Worker knows", () => {
    const renamedBilly: AccountContents = {
      ...billy,
      workers: billy.workers.map((worker) => ({
        ...worker,
        bindings: worker.bindings.map((binding) =>
          binding.name === "FILES"
            ? { ...binding, bucket_name: "renamed-files" }
            : binding
        ),
      })),
      databases: billy.databases.map((database) => ({
        ...database,
        name: "renamed-directory",
      })),
      buckets: ["renamed-files"],
      files: [],
    };

    it("deletes these parts before the Worker", async () => {
      const cloudflare = accountWith(renamedBilly);

      const { isDeleted } = await deleteInFakeAccount({
        cloudflare,
        instance: "billy",
        folder,
      });

      expect(isDeleted).toBe(true);
      expect(cloudflare.changes.slice(0, 4)).toEqual([
        "worker-secret OPERATOR_TOKEN of billy-agent",
        "d1-database renamed-directory",
        "r2-bucket renamed-files",
        "worker billy-agent",
      ]);
      expect(cloudflare.resourcesOf("Home")).toEqual(resourcesOfOthers);
    });

    it.each<ChangeKind>(["d1-database", "r2-bucket"])(
      "keeps the Worker when the delete of %s is refused, so the next run finds it",
      async (kind) => {
        const cloudflare = accountWith(renamedBilly);
        cloudflare.refuse(kind);
        const run = () =>
          deleteInFakeAccount({ cloudflare, instance: "billy", folder });

        const refused = await run();
        expect(refused.isDeleted).toBe(false);
        expect(refused.output).toContain("The Worker stays");
        expect(cloudflare.resourcesOf("Home")).toContain("worker billy-agent");

        cloudflare.allow(kind);
        const again = await run();
        expect(again.isDeleted).toBe(true);
        expect(cloudflare.resourcesOf("Home")).toEqual(resourcesOfOthers);
      }
    );

    it.each([1, 2, 3, 4, 5])(
      "finishes on the next run after a stop after %i changes",
      async (stop) => {
        const cloudflare = accountWith(renamedBilly);
        cloudflare.stopAfterChanges(stop);
        const run = () =>
          deleteInFakeAccount({ cloudflare, instance: "billy", folder });

        const stopped = await run();
        expect(stopped.isDeleted).toBe(false);
        cloudflare.continueAgain();
        const continued = await run();
        expect(continued.isDeleted).toBe(true);
        expect(cloudflare.resourcesOf("Home")).toEqual(resourcesOfOthers);
      }
    );
  });

  it("refuses a Worker that is not Billy", async () => {
    const cloudflare = createFakeCloudflare([
      {
        name: "Home",
        contents: [
          {
            workers: [
              { name: "billy-agent", bindings: [], durableClasses: [] },
            ],
            buckets: ["billy-files"],
          },
        ],
      },
    ]);

    await expect(
      deleteInFakeAccount({ cloudflare, instance: "billy", folder })
    ).rejects.toThrow("The Worker billy-agent is not a Billy Instance");
    expect(cloudflare.changes).toEqual([]);
  });

  it("leaves a Workflow with the name of the Instance that a different Worker owns", async () => {
    const cloudflare = createFakeCloudflare([
      {
        name: "Home",
        contents: [
          {
            workflows: [
              {
                name: "billy-background-job",
                className: "Shop",
                workerName: "shop",
                runningJobs: 0,
                isWorkerDeleted: false,
              },
            ],
          },
        ],
      },
    ]);
    rmSync(folder, { recursive: true });

    const { isDeleted, output } = await deleteInFakeAccount({
      cloudflare,
      instance: "billy",
      folder,
    });

    expect(isDeleted).toBe(true);
    expect(output).toContain("has nothing of an Instance");
    expect(cloudflare.changes).toEqual([]);
  });

  it("works on an account with R2 turned off", async () => {
    const cloudflare = createFakeCloudflare([
      { name: "Home", contents: [{ ...billy, buckets: [] }], hasR2: false },
    ]);

    const { isDeleted } = await deleteInFakeAccount({
      cloudflare,
      instance: "billy",
      folder,
    });

    expect(isDeleted).toBe(true);
  });

  it("shows no secret value", async () => {
    const cloudflare = accountWith(billy);
    cloudflare.refuse("image");

    const { output, operatorToken, sent } = await deleteInFakeAccount({
      cloudflare,
      instance: "billy",
      folder,
    });

    const registryPassword = `${cloudflare.accountIdOf("Home")}:push`;
    expect(operatorToken).toMatch(/^[\w-]{43}$/u);
    for (const secret of [
      cloudflare.token,
      "marked-local-token",
      registryPassword,
      Buffer.from(`v1:${registryPassword}`).toString("base64"),
      operatorToken ?? "",
    ]) {
      expect(output).not.toContain(secret);
      expect(sent.map(({ url }) => url).join("\n")).not.toContain(secret);
    }
    expect(readdirSync(workFolder, { recursive: true }).toSorted()).toEqual([
      "billy",
      nodePath.join("billy", "operator-token"),
    ]);
    expect(readFileSync(nodePath.join(folder, "operator-token"), "utf-8")).toBe(
      "marked-local-token"
    );
  });
});
