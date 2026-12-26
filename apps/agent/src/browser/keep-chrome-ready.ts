import { Effect } from "effect";

import { browserEngineNameOf } from "./browser-engine-name.ts";
import { browserFailedOf } from "./browser-failed.ts";
import { valueOfAnswer } from "./browser-session-rpc.ts";
import { chromeSnapshotKeeperOf } from "./owner-computer.ts";
import type { ComputerBindings } from "./owner-computer.ts";

export type ChromeReadiness = "not-used" | "ready";

export const keepChromeReady = (
  env: ComputerBindings & { readonly BROWSER_ENGINE: unknown }
) =>
  Effect.tryPromise({
    try: async (): Promise<ChromeReadiness> => {
      if (browserEngineNameOf(env.BROWSER_ENGINE) !== "computer") {
        return "not-used";
      }
      valueOfAnswer(await chromeSnapshotKeeperOf(env).freshChromeSnapshot());
      return "ready";
    },
    catch: (error) => browserFailedOf(error, "engine_unavailable"),
  });
