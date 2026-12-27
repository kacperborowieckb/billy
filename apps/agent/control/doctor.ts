import { existsSync } from "node:fs";
import nodePath from "node:path";

import { Option, Schema } from "effect";
import { unstable_getVarsForDev, unstable_readConfig } from "wrangler";

import {
  BrowserEngineInvalid,
  BrowserEngineNameSchema,
  browserEngineVar,
} from "../src/browser/browser-engine-name.ts";
import {
  ExcludedSitesInvalid,
  ExcludedSitesSchema,
  excludedSitesVar,
} from "../src/browser/excluded-sites.ts";
import {
  FormSendsInvalid,
  FormSendsSchema,
  formSendsVar,
} from "../src/browser/form-sends.ts";
import {
  modelPaths,
  modelPathVar,
  modelSecretNameOf,
} from "../src/model-gateway/model-access.ts";
import {
  webSearchProviderVar,
  webSearchSettings,
  WebSearchSettingSchema,
} from "../src/web-search/web-search.ts";
import {
  compactionRateFinding,
  compactionRateWindowHours,
} from "./compaction-rate.ts";
import type { CompactionRateResult } from "./compaction-rate.ts";
import { frictionCountsLines, frictionCountsWeeks } from "./friction-counts.ts";
import type { FrictionCountsResult } from "./friction-counts.ts";
import { hitRateFindings } from "./hit-rate.ts";
import type { HitRateResult } from "./hit-rate.ts";

export interface Finding {
  readonly ok: boolean;
  readonly label: string;
}

export interface Diagnosis {
  readonly configuration: readonly Finding[];
  readonly secrets: readonly Finding[];
  readonly hitRate?: HitRateResult;
  readonly compactionRate?: CompactionRateResult;
  readonly frictionCounts?: FrictionCountsResult;
}

const personalAgentBinding = "PERSONAL_AGENT";
const personalAgentClass = "PersonalAgent";
const directoryBinding = "DIRECTORY";
const operatorMetricsBinding = "OPERATOR_METRICS";
const aiBinding = "AI";

const WranglerConfigSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  main: Schema.optional(Schema.String),
  compatibility_date: Schema.optional(Schema.String),
  durable_objects: Schema.Struct({
    bindings: Schema.Array(
      Schema.Struct({ name: Schema.String, class_name: Schema.String })
    ),
  }),
  migrations: Schema.Array(
    Schema.Struct({
      new_sqlite_classes: Schema.optional(Schema.Array(Schema.String)),
    })
  ),
  d1_databases: Schema.Array(
    Schema.Struct({
      binding: Schema.String,
      database_name: Schema.optional(Schema.String),
    })
  ),
  analytics_engine_datasets: Schema.optional(
    Schema.Array(
      Schema.Struct({
        binding: Schema.String,
        dataset: Schema.optional(Schema.String),
      })
    )
  ),
  ai: Schema.optional(
    Schema.Struct({ binding: Schema.optional(Schema.String) })
  ),
  vars: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  secrets: Schema.optional(
    Schema.Struct({ required: Schema.optional(Schema.Array(Schema.String)) })
  ),
});

type WranglerConfig = typeof WranglerConfigSchema.Type;

const readWranglerConfig = (configPath: string) =>
  Schema.decodeUnknownSync(WranglerConfigSchema)(
    unstable_readConfig({ config: configPath })
  );

const finding = (ok: boolean, label: string): Finding => ({ ok, label });

const checkEntry = (config: WranglerConfig, configPath: string) => {
  const configDirectory = nodePath.dirname(configPath);
  const entry =
    config.main === undefined
      ? undefined
      : nodePath.resolve(configDirectory, config.main);
  return finding(
    entry !== undefined && existsSync(entry),
    `Worker entry: ${entry === undefined ? "not set" : nodePath.relative(configDirectory, entry)}`
  );
};

const checkPersonalAgent = (config: WranglerConfig) => {
  const binding = config.durable_objects.bindings.find(
    (candidate) => candidate.name === personalAgentBinding
  );
  const usesSqlite = config.migrations.some((migration) =>
    migration.new_sqlite_classes?.includes(personalAgentClass)
  );
  return finding(
    binding?.class_name === personalAgentClass && usesSqlite,
    `Durable Object ${personalAgentBinding}: ${binding?.class_name ?? "not bound"}${usesSqlite ? " with SQLite storage" : " without a SQLite migration"}`
  );
};

const checkDirectory = (config: WranglerConfig) => {
  const database = config.d1_databases.find(
    (candidate) => candidate.binding === directoryBinding
  );
  return finding(
    database !== undefined,
    `D1 database ${directoryBinding}: ${database?.database_name ?? "not bound"}`
  );
};

const checkAi = (config: WranglerConfig) =>
  finding(
    config.ai?.binding === aiBinding,
    `Workers AI binding ${aiBinding}: ${config.ai?.binding === aiBinding ? "bound" : "not bound"}`
  );

const decodeWebSearchSetting = Schema.decodeUnknownOption(
  WebSearchSettingSchema
);

const modelPathOf = (config: WranglerConfig) =>
  Schema.decodeUnknownOption(Schema.Literals(modelPaths))(
    config.vars?.[modelPathVar]
  );

const checkModelPath = (config: WranglerConfig) => {
  const path = modelPathOf(config);
  return finding(
    Option.isSome(path),
    `${modelPathVar}: ${Option.getOrElse(path, () => `missing or not one of ${modelPaths.join(", ")}`)}`
  );
};

const decodeBrowserEngine = Schema.decodeUnknownOption(BrowserEngineNameSchema);

const decodeFormSends = Schema.decodeUnknownOption(FormSendsSchema);

const decodeExcludedSites = Schema.decodeUnknownOption(ExcludedSitesSchema);

const checkWebSearchProvider = (config: WranglerConfig) => {
  const provider = decodeWebSearchSetting(config.vars?.[webSearchProviderVar]);
  return finding(
    Option.isSome(provider),
    `${webSearchProviderVar}: ${Option.getOrElse(provider, () => `missing or not one of ${webSearchSettings.join(", ")}`)}`
  );
};

const checkBrowserEngine = (config: WranglerConfig) => {
  const name = decodeBrowserEngine(config.vars?.[browserEngineVar]);
  return finding(
    Option.isSome(name),
    Option.match(name, {
      onNone: () => new BrowserEngineInvalid().message,
      onSome: (engine) => `${browserEngineVar}: ${engine}`,
    })
  );
};

const checkExcludedSites = (config: WranglerConfig) => {
  const sites = decodeExcludedSites(config.vars?.[excludedSitesVar]);
  return finding(
    Option.isSome(sites),
    Option.match(sites, {
      onNone: () => new ExcludedSitesInvalid().message,
      onSome: ({ length }) => `${excludedSitesVar}: ${length} domains`,
    })
  );
};

const checkFormSends = (config: WranglerConfig) => {
  const setting = decodeFormSends(config.vars?.[formSendsVar]);
  return finding(
    Option.isSome(setting),
    Option.match(setting, {
      onNone: () => new FormSendsInvalid().message,
      onSome: (formSends) => `${formSendsVar}: ${formSends}`,
    })
  );
};

export const operatorMetricsDatasetOf = (configPath: string) =>
  readWranglerConfig(configPath).analytics_engine_datasets?.find(
    (candidate) => candidate.binding === operatorMetricsBinding
  )?.dataset;

const checkSecrets = (config: WranglerConfig, configPath: string) => {
  const required = [
    ...(config.secrets?.required ?? []),
    ...Option.match(modelPathOf(config), {
      onNone: () => [],
      onSome: (path) => [modelSecretNameOf[path]],
    }),
  ];
  const available = new Set(
    Object.keys(
      unstable_getVarsForDev(configPath, undefined, {}, undefined, true, {
        required,
      })
    )
  );
  return required.map((name) =>
    finding(
      available.has(name),
      `${name} ${available.has(name) ? "is set" : "is missing"}`
    )
  );
};

export const diagnose = (configPath: string): Diagnosis => {
  const config = readWranglerConfig(configPath);
  return {
    configuration: [
      finding(
        config.name !== undefined,
        `Worker name: ${config.name ?? "not set"}`
      ),
      checkEntry(config, configPath),
      finding(
        config.compatibility_date !== undefined,
        `Compatibility date: ${config.compatibility_date ?? "not set"}`
      ),
      checkPersonalAgent(config),
      checkDirectory(config),
      checkAi(config),
      checkModelPath(config),
      checkWebSearchProvider(config),
      checkBrowserEngine(config),
      checkExcludedSites(config),
      checkFormSends(config),
    ],
    secrets: checkSecrets(config, configPath),
  };
};

const hitRateFindingsOf = (diagnosis: Diagnosis) =>
  diagnosis.hitRate === undefined ? [] : hitRateFindings(diagnosis.hitRate);

const compactionRateFindingsOf = ({ compactionRate }: Diagnosis) =>
  compactionRate === undefined || compactionRate._tag === "NotConfigured"
    ? []
    : [compactionRateFinding(compactionRate)];

export const isHealthy = (diagnosis: Diagnosis) =>
  diagnosis.frictionCounts?._tag !== "Unreadable" &&
  [
    ...diagnosis.configuration,
    ...diagnosis.secrets,
    ...hitRateFindingsOf(diagnosis),
    ...compactionRateFindingsOf(diagnosis),
  ].every((candidate) => candidate.ok);

const renderFinding = (candidate: Finding) =>
  `  ${candidate.ok ? "ok     " : "problem"}  ${candidate.label}`;

const metricNotReadLine =
  "  skipped  Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Account Analytics Read) to read the Operator metric";

const renderHitRate = (diagnosis: Diagnosis) => {
  if (diagnosis.hitRate === undefined) {
    return [];
  }
  return [
    "Prefix cache Hit Rate (Operator metric, last 24 hours, calls with no planned miss)",
    ...(diagnosis.hitRate._tag === "NotConfigured"
      ? [metricNotReadLine]
      : hitRateFindingsOf(diagnosis).map(renderFinding)),
  ];
};

const renderCompactionRate = (diagnosis: Diagnosis) => {
  if (diagnosis.compactionRate === undefined) {
    return [];
  }
  return [
    `Compactions for chat Turns (Operator metric, last ${compactionRateWindowHours} hours)`,
    ...(diagnosis.compactionRate._tag === "NotConfigured"
      ? [metricNotReadLine]
      : compactionRateFindingsOf(diagnosis).map(renderFinding)),
  ];
};

const renderFrictionCounts = ({ frictionCounts }: Diagnosis) => {
  if (frictionCounts === undefined) {
    return [];
  }
  return [
    `Approval taps, Receipt items, undos, denied calls, and invalid tool inputs (Operator metric, per Owner and week from Monday 00:00 UTC, last ${frictionCountsWeeks} weeks)`,
    ...(frictionCounts._tag === "NotConfigured"
      ? [metricNotReadLine]
      : frictionCountsLines(frictionCounts)),
  ];
};

export const renderDiagnosis = (diagnosis: Diagnosis) =>
  [
    "Configuration (wrangler.jsonc)",
    ...diagnosis.configuration.map(renderFinding),
    "Required secrets for local dev (.dev.vars, or .env and the shell environment)",
    ...diagnosis.secrets.map(renderFinding),
    ...renderHitRate(diagnosis),
    ...renderCompactionRate(diagnosis),
    ...renderFrictionCounts(diagnosis),
    isHealthy(diagnosis) ? "Result: healthy" : "Result: problems found",
  ].join("\n");
