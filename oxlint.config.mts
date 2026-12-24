import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";

export default defineConfig({
  env: core.env,
  extends: [core],
  ignorePatterns: [
    ...core.ignorePatterns,
    ".agents/skills/**",
    "apps/agent/worker-configuration.d.ts",
    "packages/billy-page/src/generated/**",
    // shadcn/ui source, kept as the CLI writes it so `shadcn add --diff` stays clean.
    "apps/site/src/components/ui/**",
  ],
  rules: {
    "max-params": ["error", { max: 3 }],
    "unicorn/prefer-set-has": "off",
  },
  overrides: [
    {
      files: ["apps/agent/**/*.ts"],
      rules: { "unicorn/no-array-method-this-argument": "off" },
    },
    {
      files: ["apps/mobile/**/*.{ts,tsx}", "packages/contracts/**/*.ts"],
      rules: { "unicorn/no-array-sort": "off" },
    },
    {
      files: ["apps/**/src/**/*.ts", "apps/**/control/**/*.ts"],
      excludeFiles: ["**/*.test.ts"],
      rules: {
        "max-lines": [
          "error",
          { max: 400, skipBlankLines: true, skipComments: true },
        ],
      },
    },
    {
      files: ["apps/agent/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              {
                name: "agents",
                message:
                  "Only apps/agent/src/personal-agent and the MCP Hub import the Agents SDK. Use its interface (decision 0003).",
              },
            ],
            patterns: [
              {
                group: ["agents/*"],
                message:
                  "Only apps/agent/src/personal-agent and the MCP Hub import the Agents SDK. Use its interface (decision 0003).",
              },
            ],
          },
        ],
      },
    },
    {
      files: [
        "apps/agent/src/personal-agent/**/*.ts",
        "apps/agent/src/mcp/mcp-hub.ts",
        "apps/agent/src/mcp/lazy-mcp-client-manager.ts",
        "apps/agent/src/mcp/sealed-oauth-provider.ts",
        "apps/agent/test/mcp-library-oauth-host.ts",
      ],
      rules: { "no-restricted-imports": "off" },
    },
  ],
});
