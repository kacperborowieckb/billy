import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect } from "effect";

import { missingAsNone } from "../cloudflare/cloudflare-api.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { readSubdomain, workerUrlOf } from "../instance/worker-address.ts";
import { runWranglerQuietly, withoutSecretsInLogs } from "../wrangler.ts";
import { settle } from "./cleanup-report.ts";
import type { CleanupReport } from "./cleanup-report.ts";
import { retryOnNetworkFailure } from "./network-retry.ts";
import { NotOwned } from "./not-owned.ts";
import type { ProofLog } from "./proof-log.ts";
import { waitUntilAddressAnswers } from "./stand-in-client.ts";

const standInWorkerPath = nodePath.join(
  import.meta.dirname,
  "stand-in-worker.ts"
);

const configOf = ({
  name,
  key,
}: {
  readonly name: string;
  readonly key: string;
}) => ({
  name,
  main: standInWorkerPath,
  compatibility_date: "2026-11-01",
  compatibility_flags: ["nodejs_compat"],
  workers_dev: true,
  vars: { ROOM_KEY: key },
  durable_objects: { bindings: [{ name: "ROOM", class_name: "Room" }] },
  migrations: [{ tag: "v1", new_sqlite_classes: ["Room"] }],
});

const removeScript = (api: AccountApi, name: string) =>
  api
    .change({
      method: "DELETE",
      path: `workers/scripts/${encodeURIComponent(name)}?force=true`,
    })
    .pipe(retryOnNetworkFailure, missingAsNone, Effect.asVoid);

const makeConfigFolder = (configFolder: string) =>
  Effect.try({
    try: () => mkdirSync(configFolder),
    catch: () =>
      new NotOwned({
        message: `The folder ${configFolder} exists already, so this run does not own it.`,
      }),
  });

export const putStandIn = Effect.fnUntraced(function* putStandIn({
  api,
  name,
  configFolder,
  log,
  report,
}: {
  readonly api: AccountApi;
  readonly name: string;
  readonly configFolder: string;
  readonly log: ProofLog;
  readonly report: CleanupReport;
}) {
  yield* makeConfigFolder(configFolder);
  yield* Effect.addFinalizer(() =>
    settle(
      report,
      `The stand-in ${name} is not removed`,
      Effect.sync(() => log.note(`[proof] removing the stand-in ${name}`)).pipe(
        Effect.andThen(removeScript(api, name))
      )
    ).pipe(
      Effect.andThen(
        settle(
          report,
          `The folder ${configFolder} is not removed`,
          Effect.try(() => rmSync(configFolder, { recursive: true }))
        )
      )
    )
  );
  const key = randomBytes(16).toString("hex");
  log.hide(key);
  const configPath = nodePath.join(configFolder, "wrangler.json");
  writeFileSync(configPath, JSON.stringify(configOf({ name, key })));
  log.note(`[proof] deploying the stand-in ${name}`);
  yield* runWranglerQuietly(["deploy", "--config", configPath], {
    ...withoutSecretsInLogs,
    CLOUDFLARE_ACCOUNT_ID: api.account.id,
  });
  const { subdomain } = yield* readSubdomain(api).pipe(retryOnNetworkFailure);
  log.hide(subdomain);
  const url = workerUrlOf(name, subdomain);
  log.note(`[proof] waiting until ${url} answers`);
  yield* waitUntilAddressAnswers(url);
  return { url, key };
});
