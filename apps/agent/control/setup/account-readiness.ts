import { Effect, Option, Schema } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { CloudflareRefused } from "../cloudflare/cloudflare-refused.ts";
import { readSubdomain } from "../instance/worker-address.ts";

export type Requirement = "workers-paid" | "r2" | "subdomain";

export type Readiness = "ready" | "missing" | "unknown";

const EntitlementsSchema = Schema.Array(
  Schema.Struct({ id: Schema.String, allocation: Schema.Unknown })
);

const SwitchSchema = Schema.Struct({ value: Schema.Boolean });

const entitlementOfPaidPlan = "containers.enabled";

const r2IsOffCode = 10_042;

const noSubdomainCode = 10_007;

const isRefusedWith = (code: number) => (failure: unknown) =>
  failure instanceof CloudflareRefused && failure.code === code;

const readinessOfPlan = (api: AccountApi) =>
  api.read("entitlements", EntitlementsSchema).pipe(
    Effect.map((entitlements): Readiness => {
      const allocation = entitlements.find(
        ({ id }) => id === entitlementOfPaidPlan
      )?.allocation;
      return Option.match(
        Schema.decodeUnknownOption(SwitchSchema)(allocation),
        {
          onNone: () => "unknown",
          onSome: ({ value }) => (value ? "ready" : "missing"),
        }
      );
    })
  );

const readyUnlessRefusedWith = (
  read: Effect.Effect<unknown, unknown>,
  code: number
) =>
  read.pipe(
    Effect.as<Readiness>("ready"),
    Effect.catchIf(isRefusedWith(code), () =>
      Effect.succeed<Readiness>("missing")
    )
  );

const readers: Readonly<
  Record<Requirement, (api: AccountApi) => Effect.Effect<Readiness, unknown>>
> = {
  "workers-paid": readinessOfPlan,
  r2: (api) =>
    readyUnlessRefusedWith(
      api.read("r2/buckets?per_page=1", Schema.Unknown),
      r2IsOffCode
    ),
  subdomain: (api) =>
    readyUnlessRefusedWith(readSubdomain(api), noSubdomainCode),
};

export const requirements = [
  "workers-paid",
  "r2",
  "subdomain",
] as const satisfies readonly Requirement[];

export const readinessOf = (api: AccountApi, requirement: Requirement) =>
  readers[requirement](api).pipe(
    Effect.orElseSucceed((): Readiness => "unknown")
  );
