import { randomUUID } from "node:crypto";

import { Effect } from "effect";
import { createTestHarness, experimental_readRawConfig } from "wrangler";

import { bookingSiteHosts } from "../browser-trial/booking-site/booking-pages.ts";
import { startBookingSite } from "./booking-site-server.ts";
import { startLocalChromes } from "./local-chrome.ts";
import { agentRoot, wranglerConfigPath } from "./workspace.ts";

interface TrialWorkerInput {
  readonly main: string;
  readonly bindings?: object;
  readonly vars?: Readonly<Record<string, string>>;
}

const startTrialWorker = ({ main, bindings, vars }: TrialWorkerInput) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const token = randomUUID();
      const { rawConfig } = experimental_readRawConfig({
        config: wranglerConfigPath,
      });
      const harness = createTestHarness({
        root: agentRoot,
        workers: [
          {
            config: {
              name: "local-browser-trial",
              main,
              compatibility_flags: rawConfig.compatibility_flags ?? [],
              ...(rawConfig.compatibility_date === undefined
                ? {}
                : { compatibility_date: rawConfig.compatibility_date }),
              ...bindings,
            },
            vars: { ...vars, TRIAL_KEY: token },
          },
        ],
      });
      const { url } = await harness.listen();
      return { harness, workerUrl: url.toString(), token };
    }),
    ({ harness }) => Effect.promise(() => harness.close())
  );

const ownerComputerBindings = {
  durable_objects: {
    bindings: [{ name: "OWNER_COMPUTER", class_name: "OwnerComputer" }],
  },
  migrations: [{ tag: "v1", new_sqlite_classes: ["OwnerComputer"] }],
};

export const startFakeTrialWorker = startTrialWorker({
  main: "browser-trial/fake-worker.ts",
});

export const startLocalChromeTrialWorker = Effect.gen(
  function* startLocalChromeTrialWorkerEffect() {
    const { port, deskUrl } = yield* startBookingSite();
    const chromesUrl = yield* startLocalChromes({
      hosts: bookingSiteHosts,
      port,
    });
    return yield* startTrialWorker({
      main: "browser-trial/local-chrome/worker.ts",
      bindings: ownerComputerBindings,
      vars: { LOCAL_CHROMES_URL: chromesUrl, BOOKING_DESK_URL: deskUrl },
    });
  }
);
