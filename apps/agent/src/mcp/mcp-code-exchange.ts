import { DateTime } from "effect";

import { mcpServerOriginOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { failureReasonOf, logMcpFailure } from "./mcp-failure.ts";
import type { OperatorClients } from "./mcp-operator-clients.ts";
import type { FetchFunction } from "./mcp-outbound-guard.ts";
import { clientStandingOf } from "./mcp-stored-sign-in.ts";
import type { PendingOAuth } from "./oauth-start.ts";
import {
  latestExchangeKey,
  settledOAuthKeyPrefix,
} from "./oauth-storage-keys.ts";
import {
  exchangeCode,
  TokenExchangeFailedError,
} from "./oauth-token-exchange.ts";
import type { SealedCredentials, StoredClient } from "./sealed-credentials.ts";

const settledLifetimeMillis = 15 * 60 * 1000;

export interface CodeExchangeDependencies {
  readonly send: FetchFunction;
  readonly storage: DurableObjectStorage;
  readonly credentials: (ownerId: string) => Promise<SealedCredentials>;
  readonly operatorClients: OperatorClients;
}

export type CodeExchangeOutcome =
  | { readonly _tag: "Failed" }
  | { readonly _tag: "Exchanged"; readonly label: string | undefined };

export interface CodeExchangeRequest {
  readonly entry: McpCatalogEntry;
  readonly pending: PendingOAuth;
  readonly nonce: string;
  readonly code: string;
}

export const exchangeAndStore = async (
  dependencies: CodeExchangeDependencies,
  { entry, pending, nonce, code }: CodeExchangeRequest
): Promise<CodeExchangeOutcome> => {
  try {
    const serverOrigin = mcpServerOriginOf(entry);
    if (pending.serverOrigin !== serverOrigin) {
      throw new TokenExchangeFailedError("server_origin_changed");
    }
    const credentials = await dependencies.credentials(pending.ownerId);
    const clientSecret =
      pending.sealedClientSecret === undefined
        ? undefined
        : await credentials.openClientSecret(
            entry.catalogId,
            nonce,
            pending.sealedClientSecret
          );
    const client: StoredClient = {
      client_id: pending.clientId,
      ...(clientSecret === undefined
        ? {}
        : {
            client_secret: clientSecret,
            client_auth_method: pending.clientAuthMethod ?? "basic",
          }),
      ...(pending.clientRegistration === undefined
        ? {}
        : { registration: pending.clientRegistration }),
      issuer: pending.issuer,
      ...(pending.registeredAuthMethod === undefined
        ? {}
        : { registered_auth_method: pending.registeredAuthMethod }),
      redirectUrl: pending.redirectUrl,
      tokenEndpoint: pending.tokenEndpoint,
      ...(pending.revocationEndpoint === undefined
        ? {}
        : { revocationEndpoint: pending.revocationEndpoint }),
    };
    const standing = clientStandingOf(
      entry,
      dependencies.operatorClients(entry.catalogId),
      client
    );
    if (standing !== "current") {
      throw new TokenExchangeFailedError(standing);
    }
    const exchanged = await exchangeCode({
      send: dependencies.send,
      tokenEndpoint: pending.tokenEndpoint,
      client,
      serverUrl: entry.serverUrl,
      code,
      codeVerifier: await credentials.openVerifier(
        entry.catalogId,
        nonce,
        pending.sealedCodeVerifier
      ),
    });
    const sealed = await credentials.sealedEntries(
      entry.catalogId,
      { ...exchanged.tokens, server_origin: serverOrigin },
      client
    );
    await credentials.forgetApiKey(entry.catalogId);
    await dependencies.storage.put({
      ...sealed,
      [latestExchangeKey(entry.catalogId)]: nonce,
      [`${settledOAuthKeyPrefix}${nonce}`]: {
        ownerId: pending.ownerId,
        catalogId: entry.catalogId,
        issuer: pending.issuer,
        issuerIsRequired: pending.issuerIsRequired,
        ...(exchanged.accountLabel === undefined
          ? {}
          : { accountLabel: exchanged.accountLabel }),
        expiresAtMillis:
          DateTime.toEpochMillis(DateTime.nowUnsafe()) + settledLifetimeMillis,
      },
    });
    return { _tag: "Exchanged", label: exchanged.accountLabel };
  } catch (error) {
    await logMcpFailure({
      phase: "token_exchange",
      catalogId: entry.catalogId,
      ...(error instanceof TokenExchangeFailedError
        ? {
            reason: error.reason,
            ...(error.httpStatus === undefined
              ? {}
              : { httpStatus: error.httpStatus }),
          }
        : { reason: failureReasonOf(error) }),
    });
    return { _tag: "Failed" };
  }
};
