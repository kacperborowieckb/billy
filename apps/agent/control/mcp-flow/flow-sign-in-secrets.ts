export const flowTestServerUrl = "https://mcp.mcp-flow.invalid/mcp";

export const flowOperatorClient = {
  clientId: "flow-operator-client",
  clientSecret: "flow-operator-client-secret-6a1c",
} as const;

export const flowApiKey = "flow-api-key-3d97";

export const flowSignInSecrets = {
  clientSecret: flowOperatorClient.clientSecret,
  apiKey: flowApiKey,
} as const;
