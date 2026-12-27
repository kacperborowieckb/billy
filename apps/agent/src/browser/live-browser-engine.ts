import { Effect, Layer } from "effect";

import type { OwnerId } from "../owner-id.ts";
import type { BrowserEngineName } from "./browser-engine-name.ts";
import { BrowserEngine } from "./browser-engine.ts";
import { browserRunEngine } from "./browser-run-engine.ts";
import type { BrowserRunBinding } from "./browser-run-engine.ts";
import { computerEngine } from "./computer-engine.ts";
import type { ExcludedSites } from "./excluded-sites.ts";
import type { FormSends } from "./form-sends.ts";
import type { OwnerComputer } from "./owner-computer.ts";

export interface BrowserEngineBindings {
  readonly BROWSER: BrowserRunBinding;
  readonly OWNER_COMPUTER: DurableObjectNamespace<OwnerComputer>;
}

const engines: Record<
  BrowserEngineName,
  (
    env: BrowserEngineBindings,
    ownerId: OwnerId,
    excludedSites: ExcludedSites
  ) => Layer.Layer<BrowserEngine>
> = {
  computer: ({ OWNER_COMPUTER }, ownerId, excludedSites) =>
    computerEngine(OWNER_COMPUTER, ownerId, excludedSites),
  "browser-run": ({ BROWSER }, _ownerId, excludedSites) =>
    browserRunEngine(BROWSER, excludedSites),
};

export interface BrowserSettings {
  readonly engine: BrowserEngineName;
  readonly excludedSites: ExcludedSites;
  readonly formSends: FormSends;
}

export const liveBrowserEngine = (
  { engine, excludedSites, formSends }: BrowserSettings,
  env: BrowserEngineBindings,
  ownerId: OwnerId
) =>
  Layer.effect(
    BrowserEngine,
    Effect.map(BrowserEngine, (service) => ({
      ...service,
      maySendForms: service.maySendForms && formSends === "on",
    }))
  ).pipe(Layer.provide(engines[engine](env, ownerId, excludedSites)));
