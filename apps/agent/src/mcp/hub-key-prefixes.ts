export const hubKeyPrefixes = {
  pendingOAuth: "oauth:",
  usedProof: "proof:",
  settledOAuth: "settled:",
  connection: "connection:",
  lastError: "last-error:",
  latestExchange: "latest-exchange:",
  removalMarker: "removing:",
  sdkServers: "sdk-servers:",
  tokens: "tokens:",
  client: "client:",
  apiKey: "api-key:",
} as const;
