import { createHash } from "node:crypto";
import nodePath from "node:path";

import { browserEngineVar } from "../../src/browser/browser-engine-name.ts";
import type { BrowserEngineName } from "../../src/browser/browser-engine-name.ts";
import type { InstanceNames } from "../instance/instance-names.ts";
import { agentRoot } from "../workspace.ts";
import type { ShippedConfig } from "./shipped-config.ts";

const engineWithNoContainer: BrowserEngineName = "browser-run";

const inAgentFolder = (path: string) => nodePath.resolve(agentRoot, path);

const largestRateLimitId = 2 ** 31;

const rateLimitIdOf = (instance: string, shippedId: string) =>
  String(
    1 +
      (createHash("sha256")
        .update(`${instance}:${shippedId}`)
        .digest()
        .readUInt32BE() %
        (largestRateLimitId - 1))
  );

const datasetOf = (instance: string) =>
  `${instance.replaceAll("-", "_")}_operator_metrics`;

export interface InstanceConfigOptions {
  readonly shipped: ShippedConfig;
  readonly names: InstanceNames;
  readonly accountId: string;
  readonly databaseId: string;
  readonly vars: Readonly<Record<string, string>>;
}

export const instanceConfigOf = ({
  shipped,
  names,
  accountId,
  databaseId,
  vars,
}: InstanceConfigOptions) => {
  const {
    $schema: _schema,
    containers: _containers,
    dev: _dev,
    ...config
  } = shipped;
  return {
    ...config,
    name: names.worker,
    account_id: accountId,
    main: inAgentFolder(config.main ?? ""),
    workers_dev: true,
    d1_databases: config.d1_databases?.map((database) => ({
      ...database,
      database_name: names.database,
      database_id: databaseId,
      migrations_dir: inAgentFolder(database.migrations_dir ?? ""),
      migrations_pattern: inAgentFolder(database.migrations_pattern ?? ""),
    })),
    r2_buckets: config.r2_buckets?.map((bucket) => ({
      ...bucket,
      bucket_name: names.bucket,
    })),
    workflows: config.workflows?.map((workflow) => ({
      ...workflow,
      name: names.workflow,
    })),
    analytics_engine_datasets: config.analytics_engine_datasets?.map(
      (dataset) => ({ ...dataset, dataset: datasetOf(names.instance) })
    ),
    ratelimits: config.ratelimits?.map((limit) => ({
      ...limit,
      namespace_id: rateLimitIdOf(names.instance, limit.namespace_id),
    })),
    vars: {
      ...config.vars,
      [browserEngineVar]: engineWithNoContainer,
      ...vars,
    },
  };
};

export type InstanceConfig = ReturnType<typeof instanceConfigOf>;
