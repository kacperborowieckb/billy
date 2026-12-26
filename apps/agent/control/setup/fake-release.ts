import { experimental_readRawConfig } from "wrangler";

import { wranglerConfigPath } from "../workspace.ts";
import type { CloneAge, Release, ShippedConfig } from "./release.ts";

const { rawConfig } = experimental_readRawConfig({
  config: wranglerConfigPath,
});

export const shippedWith = (
  vars: Readonly<Record<string, unknown>> = {},
  config: ShippedConfig = {}
): ShippedConfig =>
  ({
    ...rawConfig,
    ...config,
    vars: { ...rawConfig.vars, ...vars },
  }) as ShippedConfig;

export const commitOf = (version: number) => String(version).repeat(40);

const ageBetween = (version: number, runningCommit: string): CloneAge => {
  const running = Number(runningCommit[0]);
  if (Number.isNaN(running)) {
    return "unknown";
  }
  if (running === version) {
    return "same";
  }
  return running < version ? "newer" : "older";
};

export const fakeRelease = ({
  version = 1,
  shipped = shippedWith(),
  committed = shipped,
  isClean = true,
}: {
  readonly version?: number;
  readonly shipped?: ShippedConfig;
  readonly committed?: ShippedConfig;
  readonly isClean?: boolean;
} = {}): Release => ({
  shipped,
  committed,
  commit: commitOf(version),
  isClean,
  ageComparedTo: (runningCommit) => ageBetween(version, runningCommit),
});
