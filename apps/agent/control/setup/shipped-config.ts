import { Effect } from "effect";
import { experimental_readRawConfig } from "wrangler";
import type { Unstable_RawConfig } from "wrangler";

import { wranglerConfigPath } from "../workspace.ts";

export type ShippedConfig = Unstable_RawConfig;

export const readShippedConfig = Effect.sync(
  (): ShippedConfig =>
    experimental_readRawConfig({ config: wranglerConfigPath }).rawConfig
);

export const shippedVar = ({ vars }: ShippedConfig, name: string) =>
  String(vars?.[name] ?? "");
