import { Effect, DateTime } from "effect";

import { runLogged } from "../tracing/worker-logs.ts";
import type { KeyedQueue } from "./keyed-queue.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import type {
  McpConnectionLedger,
  McpErrorNote,
} from "./mcp-connection-ledger.ts";
import { logMcpFailure } from "./mcp-failure.ts";
import type { OperatorClients } from "./mcp-operator-clients.ts";
import type { FetchFunction } from "./mcp-outbound-guard.ts";
import { storedCredentialOf, storedSignInOf } from "./mcp-stored-sign-in.ts";
import type { StoredSignIn } from "./mcp-stored-sign-in.ts";
import { refreshTokens } from "./oauth-token-refresh.ts";
import type { SealedCredentials, StoredTokens } from "./sealed-credentials.ts";

const expiryMarginMillis = 60_000;

export type AccessOutcome =
  | { readonly _tag: "Credential"; readonly credential: string | undefined }
  | { readonly _tag: "SignInRequired" }
  | { readonly _tag: "NotConnected" }
  | { readonly _tag: "Unavailable" };

export interface McpConnectionHealthDependencies {
  readonly entryQueue: KeyedQueue;
  readonly ledger: McpConnectionLedger;
  readonly send: FetchFunction;
  readonly credentials: (ownerId: string) => Promise<SealedCredentials>;
  readonly operatorClients: OperatorClients;
  readonly tellNeedsSignIn: (
    ownerId: string,
    catalogId: string
  ) => Promise<void>;
}

interface Rejection {
  readonly entry: McpCatalogEntry;
  readonly ownerId: string;
  readonly rejectedCredential: string | undefined;
  readonly note: McpErrorNote;
}

interface OAuthRefresh {
  readonly entry: McpCatalogEntry;
  readonly ownerId: string;
  readonly signIn: Extract<StoredSignIn, { readonly _tag: "OAuth" }>;
  readonly rejectedAccessToken: string | undefined;
}

const isExpiring = (tokens: StoredTokens) =>
  tokens.expires_at_millis !== undefined &&
  tokens.expires_at_millis - expiryMarginMillis <=
    DateTime.toEpochMillis(DateTime.nowUnsafe());

const credentialOutcome = (credential: string | undefined): AccessOutcome => ({
  _tag: "Credential",
  credential,
});

const credentialOf = (
  signIn: Extract<StoredSignIn, { readonly _tag: "ApiKey" | "OAuth" }>
) => (signIn._tag === "ApiKey" ? signIn.apiKey : signIn.tokens?.access_token);

const signInRequired: AccessOutcome = { _tag: "SignInRequired" };

const notConnected: AccessOutcome = { _tag: "NotConnected" };

const unavailable: AccessOutcome = { _tag: "Unavailable" };

const unauthorizedRequest: McpErrorNote = {
  phase: "request",
  reason: "unauthorized",
  httpStatus: 401,
};

export class McpConnectionHealth {
  private readonly dependencies: McpConnectionHealthDependencies;

  constructor(dependencies: McpConnectionHealthDependencies) {
    this.dependencies = dependencies;
  }

  private async signInOf(entry: McpCatalogEntry, ownerId: string) {
    const { credentials, operatorClients } = this.dependencies;
    return storedSignInOf(entry, await credentials(ownerId), operatorClients);
  }

  async credentialFor(
    entry: McpCatalogEntry,
    ownerId: string
  ): Promise<AccessOutcome> {
    const signIn = await this.signInOf(entry, ownerId);
    const usable =
      signIn._tag === "ApiKey" ||
      (signIn._tag === "OAuth" &&
        (signIn.tokens === undefined || !isExpiring(signIn.tokens)));
    if (usable) {
      const state = await this.dependencies.ledger.stateOf(entry.catalogId);
      return state === "needs_sign_in"
        ? signInRequired
        : credentialOutcome(credentialOf(signIn));
    }
    return this.dependencies.entryQueue.run(entry.catalogId, () =>
      this.refreshInQueue(entry, ownerId, undefined)
    );
  }

  refreshWhileQueueHeld(
    entry: McpCatalogEntry,
    ownerId: string
  ): Promise<AccessOutcome> {
    return this.refreshInQueue(entry, ownerId, undefined);
  }

  async storedCredential(
    entry: McpCatalogEntry,
    ownerId: string
  ): Promise<AccessOutcome> {
    const signIn = await this.signInOf(entry, ownerId);
    switch (signIn._tag) {
      case "Replaced": {
        return signInRequired;
      }
      case "OperatorClientUnavailable": {
        return unavailable;
      }
      default: {
        return credentialOutcome(credentialOf(signIn));
      }
    }
  }

  async admitsStoredSignInWhileQueueHeld(
    entry: McpCatalogEntry,
    ownerId: string
  ) {
    const signIn = await this.signInOf(entry, ownerId);
    if (signIn._tag === "Replaced") {
      await this.dropReplacedSignIn(entry, ownerId);
      return false;
    }
    if (signIn._tag === "OperatorClientUnavailable") {
      await this.reportOperatorClientUnavailable(entry.catalogId);
      return false;
    }
    return true;
  }

  recoverFromRejection(
    entry: McpCatalogEntry,
    ownerId: string,
    rejectedCredential: string | undefined
  ): Promise<AccessOutcome> {
    return this.dependencies.entryQueue.run(entry.catalogId, () =>
      this.refreshInQueue(entry, ownerId, rejectedCredential ?? "")
    );
  }

  confirmRejection({
    entry,
    ownerId,
    rejectedCredential,
    note,
  }: Rejection): Promise<AccessOutcome> {
    return this.dependencies.entryQueue.run(entry.catalogId, async () => {
      const credentials = await this.dependencies.credentials(ownerId);
      const stored = await storedCredentialOf(entry, credentials);
      if (stored !== undefined && stored !== (rejectedCredential ?? "")) {
        return credentialOutcome(stored);
      }
      return this.enterNeedsSignIn(entry, ownerId, note);
    });
  }

  private async enterNeedsSignIn(
    entry: McpCatalogEntry,
    ownerId: string,
    note: McpErrorNote
  ): Promise<AccessOutcome> {
    const { catalogId } = entry;
    const { ledger, tellNeedsSignIn } = this.dependencies;
    const state = await ledger.stateOf(catalogId);
    if (state === undefined) {
      return notConnected;
    }
    if (state === "needs_sign_in") {
      return signInRequired;
    }
    await ledger.enterNeedsSignIn(catalogId, note);
    const credentials = await this.dependencies.credentials(ownerId);
    await credentials.forgetSignIn(catalogId);
    await tellNeedsSignIn(ownerId, catalogId);
    return signInRequired;
  }

  private async refreshInQueue(
    entry: McpCatalogEntry,
    ownerId: string,
    rejectedCredential: string | undefined
  ): Promise<AccessOutcome> {
    const { catalogId } = entry;
    const { ledger } = this.dependencies;
    const state = await ledger.stateOf(catalogId);
    if (state === "needs_sign_in") {
      return signInRequired;
    }
    if (state === undefined && rejectedCredential !== undefined) {
      return notConnected;
    }
    const signIn = await this.signInOf(entry, ownerId);
    switch (signIn._tag) {
      case "Replaced": {
        return this.dropReplacedSignIn(entry, ownerId);
      }
      case "OperatorClientUnavailable": {
        return this.reportOperatorClientUnavailable(catalogId);
      }
      case "ApiKey": {
        return rejectedCredential === undefined ||
          (signIn.apiKey !== undefined && signIn.apiKey !== rejectedCredential)
          ? credentialOutcome(signIn.apiKey)
          : this.enterNeedsSignIn(entry, ownerId, unauthorizedRequest);
      }
      case "OAuth": {
        return this.refreshOAuth({
          entry,
          ownerId,
          signIn,
          rejectedAccessToken: rejectedCredential,
        });
      }
      default: {
        return signIn satisfies never;
      }
    }
  }

  private async dropReplacedSignIn(
    entry: McpCatalogEntry,
    ownerId: string
  ): Promise<AccessOutcome> {
    const outcome = await this.enterNeedsSignIn(entry, ownerId, {
      phase: "request",
      reason: "sign_in_changed",
    });
    const credentials = await this.dependencies.credentials(ownerId);
    await credentials.forgetSignIn(entry.catalogId);
    return outcome;
  }

  private async reportOperatorClientUnavailable(
    catalogId: string
  ): Promise<AccessOutcome> {
    const reason = "operator_client_unavailable";
    await this.dependencies.ledger.recordError(catalogId, {
      phase: "refresh",
      reason,
    });
    await logMcpFailure({ phase: "call", reason, catalogId });
    return unavailable;
  }

  private async refreshOAuth({
    entry,
    ownerId,
    signIn: { tokens, client },
    rejectedAccessToken,
  }: OAuthRefresh): Promise<AccessOutcome> {
    const { catalogId } = entry;
    const { ledger } = this.dependencies;
    if (tokens === undefined) {
      return rejectedAccessToken === undefined
        ? credentialOutcome(undefined)
        : this.enterNeedsSignIn(entry, ownerId, unauthorizedRequest);
    }
    if (rejectedAccessToken !== undefined) {
      if (tokens.access_token !== rejectedAccessToken) {
        return credentialOutcome(tokens.access_token);
      }
    } else if (!isExpiring(tokens)) {
      return credentialOutcome(tokens.access_token);
    }
    if (tokens.refresh_token === undefined) {
      return this.enterNeedsSignIn(entry, ownerId, {
        phase: "refresh",
        reason: "no_refresh_token",
      });
    }
    if (client?.tokenEndpoint === undefined) {
      return this.enterNeedsSignIn(entry, ownerId, {
        phase: "refresh",
        reason: "no_token_endpoint",
      });
    }
    const outcome = await refreshTokens({
      send: this.dependencies.send,
      client,
      tokenEndpoint: client.tokenEndpoint,
      refreshToken: tokens.refresh_token,
      serverUrl: entry.serverUrl,
    });
    if (outcome._tag === "Rejected") {
      return this.enterNeedsSignIn(entry, ownerId, {
        phase: "refresh",
        reason: "invalid_grant",
        httpStatus: outcome.httpStatus,
      });
    }
    if (outcome._tag === "Unavailable") {
      await ledger.recordError(catalogId, {
        phase: "refresh",
        reason: "unavailable",
        ...(outcome.httpStatus === undefined
          ? {}
          : { httpStatus: outcome.httpStatus }),
      });
      return unavailable;
    }
    return this.save(
      await this.dependencies.credentials(ownerId),
      catalogId,
      outcome.tokens
    );
  }

  private async save(
    credentials: SealedCredentials,
    catalogId: string,
    refreshed: StoredTokens
  ): Promise<AccessOutcome> {
    try {
      await credentials.saveTokens(catalogId, refreshed);
      return credentialOutcome(refreshed.access_token);
    } catch (error) {
      await this.dependencies.ledger.recordError(catalogId, {
        phase: "refresh",
        reason: "failed",
      });
      await runLogged(
        Effect.logError("The refreshed MCP tokens were not saved", error)
      );
      return unavailable;
    }
  }
}
