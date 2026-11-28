import { DateTime } from "effect";

import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { unavailableStart } from "./mcp-consent-admission.ts";
import type { McpConsentAdmission } from "./mcp-consent-admission.ts";
import { forgetExpiredOAuthRecords } from "./mcp-expired-oauth-records.ts";
import { failureReasonOf } from "./mcp-failure.ts";
import type {
  McpConsentOutcome,
  McpOAuthRequest,
  McpOAuthStartOutcome,
} from "./mcp-hub-contract.ts";
import { McpOperatorClientMissingError } from "./mcp-operator-client-missing-error.ts";
import { McpOperatorClientsUnreadableError } from "./mcp-operator-clients-unreadable-error.ts";
import type {
  OperatorClient,
  OperatorClients,
} from "./mcp-operator-clients.ts";
import type { FetchFunction } from "./mcp-outbound-guard.ts";
import { discoverOAuth } from "./oauth-discovery.ts";
import { startOAuth } from "./oauth-start.ts";
import type { PendingOAuth } from "./oauth-start.ts";
import { pendingOAuthKeyPrefix } from "./oauth-storage-keys.ts";
import type { SealedCredentials } from "./sealed-credentials.ts";

const oauthStartLifetimeMillis = 10 * 60 * 1000;

export interface McpOAuthStarterDependencies {
  readonly admission: McpConsentAdmission;
  readonly operatorClients: OperatorClients;
  readonly send: FetchFunction;
  readonly allowedOrigins: readonly string[];
  readonly storage: DurableObjectStorage;
  readonly routingId: string;
  readonly ownerId: () => string;
  readonly credentials: (ownerId: string) => Promise<SealedCredentials>;
  readonly markAuthenticating: (catalogId: string) => Promise<void>;
}

export class McpOAuthStarter {
  private readonly dependencies: McpOAuthStarterDependencies;

  constructor(dependencies: McpOAuthStarterDependencies) {
    this.dependencies = dependencies;
  }

  private operatorClientFor(
    entry: McpCatalogEntry
  ): OperatorClient | undefined {
    const lookup = this.dependencies.operatorClients(entry.catalogId);
    if (lookup._tag === "Unreadable") {
      throw new McpOperatorClientsUnreadableError(
        "The OAuth clients secret of the Operator is invalid"
      );
    }
    if (lookup._tag === "Configured") {
      return lookup.client;
    }
    if (entry.signIn?._tag === "PreRegisteredClient") {
      throw new McpOperatorClientMissingError(
        "The Operator configured no OAuth client for this service"
      );
    }
    return undefined;
  }

  private discover(entry: McpCatalogEntry, request: McpOAuthRequest) {
    const { send, allowedOrigins } = this.dependencies;
    return discoverOAuth({
      send,
      allowedOrigins,
      serverUrl: entry.serverUrl,
      clientMetadataUrl: request.clientMetadataUrl,
      operatorClient: this.operatorClientFor(entry),
    });
  }

  async describeConsent(
    entry: McpCatalogEntry,
    request: McpOAuthRequest
  ): Promise<McpConsentOutcome> {
    try {
      const { server, client } = await this.discover(entry, request);
      return {
        outcome: "ready_to_consent",
        serverName: entry.displayName,
        authorizationServer: new URL(server.authorization_endpoint).origin,
        clientMode: client.mode,
      };
    } catch (error) {
      return unavailableStart(entry.catalogId, failureReasonOf(error));
    }
  }

  async startOAuth(request: McpOAuthRequest): Promise<McpOAuthStartOutcome> {
    const { admission, storage } = this.dependencies;
    const epoch = admission.epochOf(request.catalogId);
    const checked = await admission.check(request.catalogId);
    if (checked._tag === "Refused") {
      return { outcome: checked.outcome };
    }
    const { entry } = checked;
    if (entry.signIn?._tag === "ApiKey") {
      return unavailableStart(entry.catalogId, "sign_in_with_api_key");
    }
    try {
      const discovery = await this.discover(entry, request);
      const ownerId = this.dependencies.ownerId();
      const credentials = await this.dependencies.credentials(ownerId);
      const proof = await admission.useUpProof(
        entry.catalogId,
        request.proofId
      );
      if (proof === "unavailable") {
        return unavailableStart(entry.catalogId, "being_removed");
      }
      if (proof !== "fresh") {
        return { outcome: proof };
      }
      const started = await startOAuth({
        send: this.dependencies.send,
        discovery,
        catalogId: entry.catalogId,
        serverUrl: entry.serverUrl,
        redirectUrl: request.redirectUrl,
        clientName: "Billy",
        ownerId,
        routingId: this.dependencies.routingId,
        sealVerifier: (nonce, verifier) =>
          credentials.sealVerifier(entry.catalogId, nonce, verifier),
        sealClientSecret: (nonce, secret) =>
          credentials.sealClientSecret(entry.catalogId, nonce, secret),
        nowMillis: DateTime.toEpochMillis(DateTime.nowUnsafe()),
        lifetimeMillis: oauthStartLifetimeMillis,
      });
      return await admission.finishInQueue(entry.catalogId, epoch, async () => {
        await storage.put<PendingOAuth>(
          `${pendingOAuthKeyPrefix}${started.nonce}`,
          started.pending
        );
        await forgetExpiredOAuthRecords(storage);
        await this.dependencies.markAuthenticating(entry.catalogId);
        return {
          outcome: "started",
          serverName: entry.displayName,
          authorizationUrl: started.authorizationUrl,
        } as const;
      });
    } catch (error) {
      return unavailableStart(entry.catalogId, failureReasonOf(error));
    }
  }
}
