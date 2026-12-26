import { Effect, Schema } from "effect";

import {
  browserEngineVar,
  BrowserEngineNameSchema,
} from "../../src/browser/browser-engine-name.ts";
import type { BrowserEngineName } from "../../src/browser/browser-engine-name.ts";
import {
  ExcludedSitesSchema,
  excludedSitesVar,
} from "../../src/browser/excluded-sites.ts";
import {
  modelAccessFieldsOf,
  modelPathVar,
  modelSecretNameOf,
} from "../../src/model-gateway/model-access.ts";
import type { ModelPath } from "../../src/model-gateway/model-access.ts";
import {
  webSearchProviderVar,
  WebSearchSettingSchema,
} from "../../src/web-search/web-search.ts";
import {
  readSetupRecord,
  setupRecordOf,
  setupRecordVar,
} from "./instance-settings.ts";
import type { Values } from "./instance-settings.ts";
import { modelVarsOf } from "./model-choice.ts";
import { deployedCommitOf } from "./release.ts";
import type { Release } from "./release.ts";
import { SetupFailed } from "./setup-failed.ts";
import { unusableSettingText } from "./setup-texts.ts";

export const publicUrlVar = "EDGE_PUBLIC_URL";

export const deployedCommitVar = "DEPLOYED_COMMIT";

const engineWithNoContainer: BrowserEngineName = "browser-run";

const engineWithOwnChrome: BrowserEngineName = "computer";

export const varsOfInstance: ReadonlySet<string> = new Set([
  browserEngineVar,
  publicUrlVar,
  modelPathVar,
  webSearchProviderVar,
  "MODEL_BILLING",
  "AI_GATEWAY_URL",
  "AI_GATEWAY_ID",
]);

const varsOfRelease: ReadonlySet<string> = new Set([
  deployedCommitVar,
  setupRecordVar,
]);

export const without = (names: ReadonlySet<string>, vars: Values): Values =>
  Object.fromEntries(Object.entries(vars).filter(([name]) => !names.has(name)));

export const firstVarsOf = ({
  release: { shipped },
  modelPath,
  accountId,
  workerUrl,
}: {
  readonly release: Release;
  readonly modelPath: ModelPath;
  readonly accountId: string;
  readonly workerUrl: string;
}): Values => ({
  ...without(varsOfRelease, shipped.vars ?? {}),
  [browserEngineVar]: engineWithNoContainer,
  ...modelVarsOf(modelPath, accountId),
  [publicUrlVar]: workerUrl,
});

export const withoutReleaseVars = (vars: Values) =>
  without(varsOfRelease, vars);

export const withReleaseVars = (vars: Values, release: Release): Values => ({
  ...vars,
  [deployedCommitVar]: deployedCommitOf(release),
  [setupRecordVar]: setupRecordOf(
    without(varsOfInstance, withoutReleaseVars(release.committed.vars ?? {})),
    release.commit
  ),
});

const withChromeImage = (vars: Values, chromeImage: string): Values => ({
  ...vars,
  [setupRecordVar]: {
    ...(readSetupRecord(vars) ?? { settings: {} }),
    chromeImage,
  },
});

export const withChromeImageOf = (running: Values, vars: Values) => {
  const chromeImage = readSetupRecord(running)?.chromeImage;
  return chromeImage === undefined ? vars : withChromeImage(vars, chromeImage);
};

export const usesOwnChrome = (vars: Values) =>
  vars[browserEngineVar] === engineWithOwnChrome;

export const withOwnChrome = (vars: Values, chromeImage: string): Values => ({
  ...withChromeImage(vars, chromeImage),
  [browserEngineVar]: engineWithOwnChrome,
});

const modelSecretNames: ReadonlySet<string> = new Set(
  Object.values(modelSecretNameOf)
);

const checkedVarsOf = (
  vars: Values
): Readonly<Record<string, Schema.Decoder<unknown>>> => ({
  ...modelAccessFieldsOf(vars[modelPathVar]),
  [webSearchProviderVar]: WebSearchSettingSchema,
  [browserEngineVar]: BrowserEngineNameSchema,
  [excludedSitesVar]: ExcludedSitesSchema,
});

export const stopWhenVarIsUnusable = Effect.fnUntraced(
  function* stopWhenVarIsUnusable(
    vars: Values,
    secretNames: ReadonlySet<string>
  ) {
    for (const [name, schema] of Object.entries(checkedVarsOf(vars))) {
      const isSecret = modelSecretNames.has(name) || secretNames.has(name);
      if (!isSecret && !Schema.is(schema)(vars[name])) {
        return yield* new SetupFailed({ message: unusableSettingText(name) });
      }
    }
  }
);
