import type { McpCatalogEntry } from "./mcp-catalog.ts";
import type {
  OperatorClient,
  OperatorClientLookup,
  OperatorClients,
} from "./mcp-operator-clients.ts";
import { secretMethodOfName } from "./oauth-secret-method.ts";
import type {
  SealedCredentials,
  StoredClient,
  StoredTokens,
} from "./sealed-credentials.ts";

export type StoredSignIn =
  | { readonly _tag: "ApiKey"; readonly apiKey: string | undefined }
  | {
      readonly _tag: "OAuth";
      readonly tokens: StoredTokens | undefined;
      readonly client: StoredClient | undefined;
    }
  | { readonly _tag: "Replaced" }
  | { readonly _tag: "OperatorClientUnavailable" };

const replaced: StoredSignIn = { _tag: "Replaced" };

const operatorClientUnavailable: StoredSignIn = {
  _tag: "OperatorClientUnavailable",
};

const signInOfStanding = (standing: ClientStanding, current: StoredSignIn) => {
  switch (standing) {
    case "current": {
      return current;
    }
    case "replaced": {
      return replaced;
    }
    case "operator_client_unavailable": {
      return operatorClientUnavailable;
    }
    default: {
      return standing satisfies never;
    }
  }
};

const usesRegisteredMethod = (
  stored: StoredClient,
  { token_endpoint_auth_method: registered }: OperatorClient
) =>
  registered === undefined ||
  stored.client_auth_method === secretMethodOfName(registered);

const isSameClient = (stored: StoredClient, client: OperatorClient) =>
  stored.registration === "pre_registered" &&
  stored.issuer === client.issuer &&
  stored.client_id === client.client_id &&
  stored.client_secret === client.client_secret &&
  usesRegisteredMethod(stored, client);

export type ClientStanding =
  | "current"
  | "replaced"
  | "operator_client_unavailable";

export const clientStandingOf = (
  entry: McpCatalogEntry,
  lookup: OperatorClientLookup,
  client: StoredClient | undefined
): ClientStanding => {
  if (entry.signIn?._tag === "ApiKey") {
    return "replaced";
  }
  const wantsOperatorClient =
    entry.signIn?._tag === "PreRegisteredClient" ||
    client?.registration === "pre_registered";
  if (lookup._tag === "Configured") {
    return client !== undefined && isSameClient(client, lookup.client)
      ? "current"
      : "replaced";
  }
  if (lookup._tag === "Unreadable") {
    return wantsOperatorClient ? "operator_client_unavailable" : "current";
  }
  if (entry.signIn?._tag === "PreRegisteredClient") {
    return "operator_client_unavailable";
  }
  return client?.registration === "pre_registered" ? "replaced" : "current";
};

export const storedSignInOf = async (
  entry: McpCatalogEntry,
  credentials: SealedCredentials,
  operatorClients: OperatorClients
): Promise<StoredSignIn> => {
  const { catalogId } = entry;
  const apiKey = await credentials.apiKey(catalogId);
  const tokens = await credentials.tokens(catalogId);
  if (entry.signIn?._tag === "ApiKey") {
    return tokens === undefined ? { _tag: "ApiKey", apiKey } : replaced;
  }
  if (apiKey !== undefined) {
    return replaced;
  }
  if (tokens === undefined) {
    return { _tag: "OAuth", tokens, client: undefined };
  }
  const client = await credentials.client(catalogId);
  return signInOfStanding(
    clientStandingOf(entry, operatorClients(catalogId), client),
    { _tag: "OAuth", tokens, client }
  );
};

export const storedCredentialOf = async (
  entry: McpCatalogEntry,
  credentials: SealedCredentials
) => {
  if (entry.signIn?._tag === "ApiKey") {
    return credentials.apiKey(entry.catalogId);
  }
  const tokens = await credentials.tokens(entry.catalogId);
  return tokens?.access_token;
};
