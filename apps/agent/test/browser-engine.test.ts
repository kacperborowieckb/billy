import { env } from "cloudflare:test";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { runEngineContract } from "../browser-trial/engine-contract.ts";
import { fakeBrowserEngine } from "../browser-trial/test-site/fake-browser-engine.ts";
import type { ContractLine } from "../browser-trial/trial-contract.ts";
import { browserEngineNameOf } from "../src/browser/browser-engine-name.ts";
import { BrowserEngine } from "../src/browser/browser-engine.ts";
import {
  excludedSitesOf,
  isOnExcludedSite,
} from "../src/browser/excluded-sites.ts";
import type { FormSends } from "../src/browser/form-sends.ts";
import { liveBrowserEngine } from "../src/browser/live-browser-engine.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { decodeTurnEnv } from "../src/personal-agent/turn-services.ts";

describe("the fake Browser Engine", () => {
  it(
    "passes the contract of a Browser Engine",
    { timeout: 40_000 },
    async () => {
      const lines: ContractLine[] = [];

      await Effect.runPromise(
        runEngineContract("https://site.example", (line) =>
          Effect.sync(() => lines.push(line))
        ).pipe(Effect.provide(fakeBrowserEngine()))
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

const maySend = (engine: "computer" | "browser-run", formSends: FormSends) =>
  Effect.runPromise(
    BrowserEngine.pipe(
      Effect.map(({ maySendForms }) => maySendForms),
      Effect.provide(
        liveBrowserEngine(
          { engine, formSends, excludedSites: [] },
          env,
          OwnerIdSchema.make("owner")
        )
      )
    )
  );

describe("BROWSER_FORM_SENDS", () => {
  it("permits a send only when it is on and the engine can hold the values", async () => {
    expect(await maySend("computer", "on")).toBe(true);
    expect(await maySend("computer", "off")).toBe(false);
    expect(await maySend("browser-run", "on")).toBe(false);
  });

  it.each(["", "yes", undefined])("refuses %s", async (setting) => {
    const error = await Effect.runPromise(
      Effect.flip(
        decodeTurnEnv({
          ...env,
          AI_GATEWAY_URL: "https://gateway.example",
          BROWSER_FORM_SENDS: setting,
        } as unknown as Env)
      )
    );
    expect(error.names).toStrictEqual(["BROWSER_FORM_SENDS"]);
  });
});

describe("BROWSER_EXCLUDED_SITES", () => {
  it.each([
    "https://www.amazon.com/dp/1",
    "https://amazon.pl",
    "https://www.amazon.co.uk./gp",
    "http://amazon.de:8080/",
    "https://amzn.to/3abc",
  ])("ships with %s", (url) => {
    expect(isOnExcludedSite(url, env.BROWSER_EXCLUDED_SITES)).toBe(true);
  });

  it.each([
    "https://notamazon.com/",
    "https://amazon.com.example.org/",
    "https://shop.example/?next=https://www.amazon.com/",
    "not an address",
  ])("leaves %s", (url) => {
    expect(isOnExcludedSite(url, env.BROWSER_EXCLUDED_SITES)).toBe(false);
  });

  it("accepts an empty list", () => {
    expect(excludedSitesOf([])).toStrictEqual([]);
  });

  it.each([undefined, "amazon.com", ["https://amazon.com"], ["amazon"]])(
    "refuses %s",
    async (setting) => {
      expect(() => excludedSitesOf(setting)).toThrow(
        "BROWSER_EXCLUDED_SITES: missing or not a list of domains"
      );
      const error = await Effect.runPromise(
        Effect.flip(
          decodeTurnEnv({
            ...env,
            AI_GATEWAY_URL: "https://gateway.example",
            BROWSER_EXCLUDED_SITES: setting,
          } as unknown as Env)
        )
      );
      expect(error.names).toStrictEqual(["BROWSER_EXCLUDED_SITES"]);
    }
  );
});
