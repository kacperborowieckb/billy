import { builtinModules } from "node:module";

import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { experimental_readRawConfig } from "wrangler";

import { testAiGatewayToken } from "./test/ai-gateway-token.ts";
import { testLimitMillis, waitLimitMillis } from "./test/wait-limit.ts";
import { wranglerBindingNames } from "./test/wrangler-binding-names.ts";

const testSecrets = {
  MCP_TEST_SERVER_URL: "https://mcp.test.example/mcp",
  EDGE_PUBLIC_URL: "https://edge.test.example",
  AI_GATEWAY_TOKEN: testAiGatewayToken,
  MCP_SEALING_KEYS:
    "test-1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=,test-0:Hx4dHBsaGRgXFhUUExIREA8ODQwLCgkIBwYFBAMCAQA=",
  OPERATOR_TOKEN: "test-operator-token",
  OWNER_PROOF_TOKEN_KEY: "ICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk6Ozw9Pj8=",
  TELEGRAM_BOT_TOKEN: "test-telegram-bot-token",
  TELEGRAM_WEBHOOK_SECRET: "test-telegram-webhook-secret",
};

Object.assign(process.env, testSecrets);

const refuseNetwork = (request: Request) =>
  new Response(`Network is off in tests: ${request.url}`, { status: 503 });

const directoryMigrations = await readD1Migrations({
  projectPath: import.meta.dirname,
  migrationsDir: "src/directory/migrations",
  migrationsPattern: "src/directory/migrations/*/migration.sql",
});

const { rawConfig } = experimental_readRawConfig({
  config: "./wrangler.jsonc",
});

const bindingNames = wranglerBindingNames(rawConfig);

const rateLimitPeriodSeconds = Object.fromEntries(
  (rawConfig.ratelimits ?? []).map(({ name, simple }) => [name, simple.period])
);

const isNodeBuiltin = (id: string) =>
  id.startsWith("node:") || builtinModules.includes(id);

const sqlModuleOf = (sql: string) => ({
  code: `export default ${JSON.stringify(sql)};`,
  map: null,
});

const sqlAsText = {
  name: "sql-as-text",
  enforce: "pre" as const,
  transform: (code: string, id: string) =>
    id.endsWith(".sql") ? sqlModuleOf(code) : undefined,
};

const expectedLogMessages = [
  "MCP failure",
  "MCP tool definition changed",
  "MCP tool catalog",
  "MCP call",
  "Approval path",
];

const isExpectedLogRecord = (log: string) =>
  /\bfiberId:/u.test(log) &&
  expectedLogMessages.some((message) => log.includes(`'${message}'`));

const waitLimitSetup = "./test/wait-limit-setup.ts";

const timeLimits = {
  testTimeout: testLimitMillis,
  hookTimeout: testLimitMillis,
  expect: { poll: { timeout: waitLimitMillis } },
};

export default defineConfig({
  test: {
    onConsoleLog: (log) => (isExpectedLogRecord(log) ? false : undefined),
    projects: [
      {
        plugins: [
          cloudflareTest({
            main: "./test/worker.ts",
            wrangler: { configPath: "./wrangler.jsonc" },
            remoteBindings: false,
            miniflare: {
              bindings: testSecrets,
              outboundService: refuseNetwork,
            },
          }),
        ],
        test: {
          name: "worker",
          isolate: false,
          include: ["test/**/*.test.ts"],
          exclude: ["test/unit/**"],
          setupFiles: [waitLimitSetup, "./test/fresh-storage-per-file.ts"],
          ...timeLimits,
          provide: {
            directoryMigrations,
            bindingNames,
            rateLimitPeriodSeconds,
          },
          deps: {
            optimizer: {
              ssr: {
                enabled: true,
                include: [
                  "agents",
                  "effect",
                  "drizzle-orm",
                  "drizzle-orm/effect-d1",
                  "drizzle-orm/effect-sqlite-do",
                  "drizzle-orm/effect-sqlite-do/migrator",
                  "drizzle-orm/sqlite-core",
                  "@effect/sql-d1",
                  "@effect/sql-sqlite-do",
                  "ai",
                  "ai/test",
                  "zod",
                  "agents/lifecycle",
                  "agents/mcp/client",
                  "agents/mcp/do-oauth-client-provider",
                  "@modelcontextprotocol/client",
                  "@cfworker/json-schema",
                  "@ai-sdk/openai-compatible",
                  "effect/testing",
                  "effect/sql/SqlError",
                  "drizzle-orm/effect-core",
                ],
                rolldownOptions: { external: isNodeBuiltin },
              },
            },
          },
        },
      },
      {
        plugins: [sqlAsText],
        test: {
          name: "unit",
          setupFiles: [waitLimitSetup],
          ...timeLimits,
          include: ["test/unit/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        plugins: [sqlAsText],
        test: {
          name: "control",
          setupFiles: [waitLimitSetup],
          ...timeLimits,
          include: ["control/**/*.test.ts"],
          environment: "node",
        },
      },
    ],
  },
});
