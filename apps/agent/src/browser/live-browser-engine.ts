import type { Layer } from "effect";

import type { OwnerId } from "../owner-id.ts";
import type { BrowserEngineName } from "./browser-engine-name.ts";
import type { BrowserEngine } from "./browser-engine.ts";
import { browserRunEngine } from "./browser-run-engine.ts";
import type { BrowserRunBinding } from "./browser-run-engine.ts";
import { computerEngine } from "./computer-engine.ts";
import type { OwnerComputer } from "./owner-computer.ts";

export interface BrowserEngineBindings {
  readonly BROWSER: BrowserRunBinding;
  readonly OWNER_COMPUTER: DurableObjectNamespace<OwnerComputer>;
}

const engines: Record<
  BrowserEngineName,
  (env: BrowserEngineBindings, ownerId: OwnerId) => Layer.Layer<BrowserEngine>
> = {
  computer: ({ OWNER_COMPUTER }, ownerId) =>
    computerEngine(OWNER_COMPUTER, ownerId),
  "browser-run": ({ BROWSER }) => browserRunEngine(BROWSER),
};

export const liveBrowserEngine = (
  name: BrowserEngineName,
  env: BrowserEngineBindings,
  ownerId: OwnerId
) => engines[name](env, ownerId);
