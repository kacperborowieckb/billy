import { Effect, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { describe, expect, it } from "vitest";

import { createFakeCloudflare } from "../fake-cloudflare/fake-cloudflare.ts";
import type { CloudflareAccount } from "./cloudflare-api.ts";
import { openAccount } from "./open-account.ts";

const openWith = async (
  accountNames: readonly string[],
  choose: (accounts: readonly CloudflareAccount[]) => CloudflareAccount
) => {
  const cloudflare = createFakeCloudflare(
    accountNames.map((name) => ({ name }))
  );
  const { account } = await Effect.runPromise(
    openAccount(Effect.succeed(Redacted.make(cloudflare.token)), (accounts) =>
      Effect.sync(() => choose(accounts))
    ).pipe(Effect.provideService(FetchHttpClient.Fetch, cloudflare.fetch))
  );
  return account.name;
};

const mustNotAsk = () => {
  throw new Error("The only account needs no question");
};

describe("the choice of the Cloudflare account", () => {
  it("takes the only account with no question", async () => {
    expect(await openWith(["Home"], mustNotAsk)).toBe("Home");
  });

  it("asks when the login has more than one account", async () => {
    const seen: string[] = [];
    const name = await openWith(["Home", "Work"], (accounts) => {
      seen.push(...accounts.map((account) => account.name));
      return accounts[1] ?? mustNotAsk();
    });

    expect(seen).toEqual(["Home", "Work"]);
    expect(name).toBe("Work");
  });

  it("says when the login has no account", async () => {
    await expect(openWith([], mustNotAsk)).rejects.toThrow(
      "This Cloudflare login has no account. Run pnpm exec wrangler login"
    );
  });
});
