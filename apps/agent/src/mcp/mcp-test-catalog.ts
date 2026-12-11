import type { McpCatalogEntry } from "./mcp-catalog.ts";

export const testMcpCatalogId = "test_server";

export const secondTestMcpCatalogId = "second_test_server";

export const clientTestMcpCatalogId = "client_test_server";

export const apiKeyTestMcpCatalogId = "api_key_test_server";

export const testMcpCatalogEntry = (serverUrl: string): McpCatalogEntry => ({
  catalogId: testMcpCatalogId,
  displayName: "Test server",
  description: "A test-only MCP server with fake pages.",
  serverUrl,
  pollSeconds: 60,
  tools: [
    {
      name: "search",
      fingerprint: "M3m6BoBW9-9-dk9nj7FDKHIBJuu7bZXH_KS5_Px4WPc",
      kind: "read",
      resultIds: { field: "id", shape: { _tag: "Uuid" } },
    },
    {
      name: "fetch",
      fingerprint: "xMHAAHKI4ndzJfPdkw8LnMBabO_YFYnJhv82UnlaZ5A",
      kind: "read",
      idArguments: ["id"],
    },
    {
      name: "list_changes",
      fingerprint: "a0dUexh8Ew0PISn5URbj9OPq2kkvyHFfbzjiuBO-iC0",
      kind: "read",
    },
    {
      name: "big_dump",
      fingerprint: "ylgQuV4h-PHtzSCKfqSc_0H1yFHXD5dymggFvJGCasM",
      kind: "read",
    },
    {
      name: "slow_read",
      fingerprint: "6otMN3Wx4ZaWY6i5VebqVG5YzXPrj5qQg7wNvodlpoE",
      kind: "read",
    },
    {
      name: "failing_read",
      fingerprint: "N_tt5c_o6IQLLFIbR3jtgMjetjOMH4UWwH5XZCcOXaw",
      kind: "read",
    },
    {
      name: "rejecting_read",
      fingerprint: "OZvNxu6714gfmtBdesrmkPvAlZihXSQdTaFbJ9GNysc",
      kind: "read",
    },
    {
      name: "poisoned_read",
      fingerprint: "9XpLBnLs2Johlvh2jGeKpY6B0P0UDJKRjuVkJIcoM3s",
      kind: "read",
    },
    {
      name: "archive_page",
      fingerprint: "0BnTaquk3cqU_f3PgNkLkwAC9l1VacNV8hlhM-wf2Fo",
      summary: "archive page {id}",
    },
    {
      name: "create_page",
      fingerprint: "g0iB4LPZMqry8Y-dJXYjvHDBa-8nQ4YysXiegPRmjD4",
      kind: "destructive",
      summary: "create page {title}",
    },
    {
      name: "rename_page",
      fingerprint: "EjD2DWljae3jFEmMM7ZnSRWom36d8-_XedlI8X8LFkE",
      kind: "write",
      summary: "rename page {id} to {title}",
    },
    {
      name: "slow_write",
      fingerprint: "INJqVbXvksu0qbc29fEDXxSywVEmWmI2udiHgiZRHIE",
      kind: "destructive",
      summary: "write page {title}",
    },
    {
      name: "trash_page",
      fingerprint: "hOH5zulyYjlqqoEWJaWPbcTDYfqX3bkTTfxt_BENA24",
      kind: "destructive",
      deletion: { _tag: "Always" },
      summary: "move page {id} to Trash",
    },
    {
      name: "failing_write",
      fingerprint: "TyhFQYiQaxsLQRyxCj8hiR0umc302vPbNaM2ibAjyB4",
      kind: "destructive",
      summary: "write a failing page",
    },
    {
      name: "add_card",
      fingerprint: "6FFjjNXyvLlFj7qk9_Bvc1c_-hbxFE-B8M8UDFwRuZE",
      pinnedDefinition: {
        description: "Add a card to a board",
        inputSchema: {
          type: "object",
          properties: { id: { type: "string" }, board: { type: "string" } },
          required: ["id"],
        },
      },
      inverse: {
        tool: "remove_card",
        arguments: {
          cardId: { _tag: "ResultField", field: "id" },
          board: { _tag: "CallArgument", argument: "board" },
        },
      },
      outcome: { confirmedId: ["id"] },
    },
    {
      name: "remove_card",
      fingerprint: "Bb5PFkp_iF1y8TIDz49itRxray3wPEihTPHNuPhq5QY",
      pinnedDefinition: {
        description: "Remove a card from a board",
        inputSchema: {
          type: "object",
          properties: { cardId: { type: "string" }, board: { type: "string" } },
          required: ["cardId"],
        },
      },
      deletion: { _tag: "Always" },
    },
    {
      name: "send_message",
      fingerprint: "CmmaAMyqaaFSRmBvFAxPi6SqOBiHEdT2D1PKTLfqzgY",
      send: { _tag: "Always" },
      pinnedDefinition: {
        description: "Send a message to one address",
        inputSchema: {
          type: "object",
          properties: { to: { type: "string" }, text: { type: "string" } },
          required: ["to", "text"],
        },
      },
      grantBounds: { to: { kind: "exactValues", label: "address" } },
      outcome: { confirmedId: ["id"], failure: ["error"] },
      summary: "send {text} to {to}",
      shortSummary: "send {text} to {to}",
    },
    {
      name: "wipe_workspace",
      fingerprint: "k0KQKV82KQ7XwDR843HIBzB_pw0BEns4n8HPSicHVWU",
      kind: "blocked",
    },
  ],
});

export const secondTestMcpCatalogEntry = (
  serverUrl: string
): McpCatalogEntry => ({
  ...testMcpCatalogEntry(`${serverUrl}/second`),
  catalogId: secondTestMcpCatalogId,
  displayName: "Second test server",
  description: "A second test-only MCP server with the same fake pages.",
});

export const clientTestMcpCatalogEntry = (
  serverUrl: string
): McpCatalogEntry => ({
  ...testMcpCatalogEntry(`${serverUrl}/client`),
  catalogId: clientTestMcpCatalogId,
  displayName: "Client test server",
  description: "A test-only MCP server that needs a pre-registered client.",
  signIn: { _tag: "PreRegisteredClient" },
  authorizationRequest: {
    scopes: [
      "https://mcp.test.example/auth/pages.readonly",
      "https://mcp.test.example/auth/pages.drafts",
    ],
    parameters: { access_type: "offline", prompt: "consent" },
  },
});

export const apiKeyTestMcpCatalogEntry = (
  serverUrl: string
): McpCatalogEntry => ({
  ...testMcpCatalogEntry(`${serverUrl}/api-key`),
  catalogId: apiKeyTestMcpCatalogId,
  displayName: "API key test server",
  description: "A test-only MCP server that needs an API key.",
  signIn: { _tag: "ApiKey" },
});
