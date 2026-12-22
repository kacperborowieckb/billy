import { randomUUID } from "node:crypto";

import { Effect } from "effect";
import { createTestHarness, experimental_readRawConfig } from "wrangler";

import { agentRoot, wranglerConfigPath } from "./workspace.ts";

export const startLocalTrialWorker = Effect.acquireRelease(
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
            name: "fake-browser-trial",
            main: "browser-trial/fake-worker.ts",
            compatibility_flags: rawConfig.compatibility_flags ?? [],
            ...(rawConfig.compatibility_date === undefined
              ? {}
              : { compatibility_date: rawConfig.compatibility_date }),
          },
          vars: { TRIAL_KEY: token },
        },
      ],
    });
    const { url } = await harness.listen();
    return { harness, workerUrl: url.toString(), token };
  }),
  ({ harness }) => Effect.promise(() => harness.close())
);
