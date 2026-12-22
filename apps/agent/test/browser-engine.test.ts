import { env } from "cloudflare:test";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { runEngineContract } from "../browser-trial/engine-contract.ts";
import { fakeBrowserEngine } from "../browser-trial/test-site/fake-browser-engine.ts";
import type { ContractLine } from "../browser-trial/trial-contract.ts";
import { browserEngineNameOf } from "../src/browser/browser-engine-name.ts";
import { decodeTurnEnv } from "../src/personal-agent/turn-services.ts";

describe("the fake Browser Engine", () => {
  it(
    "passes the contract of a Browser Engine",
    { timeout: 20_000 },
    async () => {
      const lines: ContractLine[] = [];

      await Effect.runPromise(
        runEngineContract("https://site.example", (line) =>
          Effect.sync(() => lines.push(line))
        ).pipe(Effect.provide(fakeBrowserEngine))
      );

      expect(lines.length).toBeGreaterThan(0);
      expect(lines.filter(({ passed }) => !passed)).toStrictEqual([]);
    }
  );
});

describe("BROWSER_ENGINE", () => {
  it.each(["computer", "browser-run"])("accepts %s", (name) => {
    expect(browserEngineNameOf(name)).toBe(name);
  });

  it.each(["", "firefox", undefined])("refuses %s", async (name) => {
    expect(() => browserEngineNameOf(name)).toThrow(
      "BROWSER_ENGINE: missing or not one of computer, browser-run"
    );

    const error = await Effect.runPromise(
      Effect.flip(
        decodeTurnEnv({
          ...env,
          AI_GATEWAY_URL: "https://gateway.example",
          BROWSER_ENGINE: name,
        } as unknown as Env)
      )
    );
    expect(error.names).toStrictEqual(["BROWSER_ENGINE"]);
  });
});
