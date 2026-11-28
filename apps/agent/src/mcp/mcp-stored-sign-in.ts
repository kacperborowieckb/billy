import type { McpCatalogEntry } from "./mcp-catalog.ts";
import type {
  OperatorClientLookup,
  OperatorClients,
} from "./mcp-operator-clients.ts";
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

const isSameClient = (
  stored: StoredClient,
  lookup: OperatorClientLookup & { readonly _tag: "Configured" }
) =>
  stored.registration === "pre_registered" &&
  stored.client_id === lookup.client.client_id &&
  stored.client_secret === lookup.client.client_secret;

interface OAuthRecords {
  readonly tokens: StoredTokens;
  readonly client: StoredClient | undefined;
}

const oauthSignInOf = (
  entry: McpCatalogEntry,
  lookup: OperatorClientLookup,
  { tokens, client }: OAuthRecords
): StoredSignIn => {
  const current: StoredSignIn = { _tag: "OAuth", tokens, client };
  const wantsOperatorClient =
    entry.signIn?._tag === "PreRegisteredClient" ||
    client?.registration === "pre_registered";
  if (lookup._tag === "Configured") {
    return client !== undefined && isSameClient(client, lookup)
      ? current
      : replaced;
  }
  if (lookup._tag === "Unreadable") {
    return wantsOperatorClient ? operatorClientUnavailable : current;
  }
  if (entry.signIn?._tag === "PreRegisteredClient") {
    return operatorClientUnavailable;
  }
  return client?.registration === "pre_registered" ? replaced : current;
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
  return oauthSignInOf(entry, operatorClients(catalogId), {
    tokens,
    client: await credentials.client(catalogId),
  });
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
