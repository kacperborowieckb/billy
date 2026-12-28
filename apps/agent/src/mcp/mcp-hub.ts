import { Lifecycle } from "agents/lifecycle";
import { DurableObject } from "cloudflare:workers";
import { Effect } from "effect";

import { OwnerIdSchema } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import type { McpConnectionState } from "../personal-agent/storage-values.ts";
import { runLogged } from "../tracing/worker-logs.ts";
import { KeyedQueue } from "./keyed-queue.ts";
import { LazyMcpClientManager } from "./lazy-mcp-client-manager.ts";
import { allowedOriginsOf } from "./mcp-allowed-origins.ts";
import {
  apiKeyConsentOf,
  McpApiKeyConnector,
} from "./mcp-api-key-connector.ts";
import { McpCallGateway } from "./mcp-call-gateway.ts";
import { mcpCatalogFor } from "./mcp-catalog-for-env.ts";
import { mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalog } from "./mcp-catalog.ts";
import { McpConnectionHealth } from "./mcp-connection-health.ts";
import { McpConnectionLedger } from "./mcp-connection-ledger.ts";
import { McpConnectionSetup } from "./mcp-connection-setup.ts";
import { McpConsentAdmission } from "./mcp-consent-admission.ts";
import { McpDisconnector } from "./mcp-disconnector.ts";
import type {
  McpAddConnectionOutcome,
  McpApiKeyOutcome,
  McpApiKeyRequest,
  McpCallbackOutcome,
  McpCallOutcome,
  McpCallRequest,
  McpConsentOutcome,
  McpHubRpc,
  McpRefreshOutcome,
  McpRetryRequest,
  McpOAuthCallback,
  McpOAuthRequest,
  McpOAuthStartOutcome,
} from "./mcp-hub-contract.ts";
import { McpOAuthCompleter } from "./mcp-oauth-completer.ts";
import { McpOAuthStarter } from "./mcp-oauth-starter.ts";
import { operatorClientOf } from "./mcp-operator-clients.ts";
import type { OperatorClients } from "./mcp-operator-clients.ts";
import { guardedFetch } from "./mcp-outbound-guard.ts";
import type { FetchFunction } from "./mcp-outbound-guard.ts";
import { McpServerConnector } from "./mcp-server-connector.ts";
import { McpToolCopySync } from "./mcp-tool-copy-sync.ts";
import type { McpLastError } from "./oauth-storage-keys.ts";
import { SealedCredentials } from "./sealed-credentials.ts";
import { parseSealKeyring } from "./token-seal.ts";
import type { SealKeyring } from "./token-seal.ts";

const apiKeyCloseDeadlineMillis = 3000;

const sendFromWorker: FetchFunction = (input, init) => fetch(input, init);

export class McpHub extends DurableObject<Env> implements McpHubRpc {
  protected readonly send: FetchFunction = sendFromWorker;

  protected readonly catalog: McpCatalog = mcpCatalogFor(this.env);

  protected readonly allowedOrigins = allowedOriginsOf(this.env);

  private readonly manager = new LazyMcpClientManager("billy-mcp-hub", "1.0.0");

  readonly lifecycle = Lifecycle.install(this).use(this.manager);

  protected readonly operatorClientsSecret = (): string | undefined =>
    this.env.MCP_OAUTH_CLIENTS;

  private readonly operatorClients: OperatorClients = (catalogId) =>
    operatorClientOf(this.operatorClientsSecret(), catalogId);

  private keyring: Promise<SealKeyring> | undefined;

  private readonly guardedSend: FetchFunction = (input, init) =>
    guardedFetch(this.send, this.allowedOrigins)(input, init);

  private readonly ledger = new McpConnectionLedger(this.ctx.storage);

  protected readonly entryQueue = new KeyedQueue();

  private readonly health = new McpConnectionHealth({
    entryQueue: this.entryQueue,
    ledger: this.ledger,
    send: this.guardedSend,
    credentials: (ownerId) => this.credentialsOf(ownerId),
    operatorClients: this.operatorClients,
    tellNeedsSignIn: (ownerId, catalogId) =>
      this.tellStateQuietly(ownerId, catalogId, "needs_sign_in"),
  });

  private readonly connector = new McpServerConnector({
    manager: this.manager,
    storage: this.ctx.storage,
    start: () => this.lifecycle.start(),
    send: (input, init) => this.send(input, init),
    allowedOrigins: this.allowedOrigins,
    credentials: (ownerId) => this.credentialsOf(ownerId),
    health: this.health,
  });

  private readonly toolCopies = new McpToolCopySync({
    catalog: this.catalog,
    entryQueue: this.entryQueue,
    ledger: this.ledger,
    epochOf: (catalogId) => this.connector.epochOf(catalogId),
    isLive: (catalogId, epoch) => this.connector.isLive(catalogId, epoch),
    copiesOf: (id, epoch) => this.connector.toolCopiesOf(id, epoch),
    refreshTools: (catalogId, ownerId, options) => {
      const entry = mcpEntryOf(this.catalog, catalogId);
      return entry === undefined
        ? Promise.resolve("failed" as const)
        : this.connector.refreshTools(entry, ownerId, options);
    },
    closeLive: (id, epoch) => this.connector.close(id, epoch),
    deliver: async (catalogId, copies) => {
      const agent = await this.agentOf(this.ownerName());
      await agent.receiveMcpToolCatalog(catalogId, copies);
    },
  });

  private readonly toolListWatch = this.manager.onServerStateChanged(() => {
    // oxlint-disable-next-line no-void
    void this.toolCopies.onServerStateChanged();
  });

  private readonly admission = new McpConsentAdmission({
    catalog: this.catalog,
    storage: this.ctx.storage,
    entryQueue: this.entryQueue,
    isReady: (catalogId) => this.ledger.isReady(catalogId),
    isBeingRemoved: (catalogId) => this.ledger.isBeingRemoved(catalogId),
    entryEpochOf: (catalogId) => this.connector.epochOf(catalogId),
  });

  private readonly oauth = new McpOAuthStarter({
    admission: this.admission,
    operatorClients: this.operatorClients,
    send: this.guardedSend,
    allowedOrigins: this.allowedOrigins,
    storage: this.ctx.storage,
    routingId: this.ctx.id.toString(),
    ownerId: () => this.ownerName(),
    credentials: (ownerId) => this.credentialsOf(ownerId),
    markAuthenticating: async (catalogId) => {
      if ((await this.ledger.stateOf(catalogId)) === undefined) {
        await this.tellState(this.ownerName(), catalogId, "authenticating");
      }
    },
  });

  protected readonly completer = new McpOAuthCompleter({
    entryQueue: this.entryQueue,
    catalog: this.catalog,
    send: this.guardedSend,
    storage: this.ctx.storage,
    credentials: (ownerId) => this.credentialsOf(ownerId),
    operatorClients: this.operatorClients,
    isReady: (catalogId) => this.ledger.isReady(catalogId),
    connect: (completion) => this.setup.connectAfterConsent(completion),
    markFailed: async (ownerId, catalogId) => {
      await this.ledger.recordError(catalogId, {
        phase: "token_exchange",
        reason: "failed",
      });
      await this.tellState(ownerId, catalogId, "failed");
    },
  });

  private readonly calls = new McpCallGateway({
    catalog: this.catalog,
    entryQueue: this.entryQueue,
    ledger: this.ledger,
    connector: this.connector,
    ownerId: () => this.ownerName(),
    tellNeedsSignIn: (ownerId, catalogId) =>
      this.tellStateQuietly(ownerId, catalogId, "needs_sign_in"),
    sendToolCopyAgain: (catalogId, epoch) =>
      this.sendToolCopyAgainQuietly(catalogId, epoch),
  });

  protected readonly setup = new McpConnectionSetup({
    catalog: this.catalog,
    entryQueue: this.entryQueue,
    health: this.health,
    connector: this.connector,
    ledger: this.ledger,
    toolCopies: this.toolCopies,
    ownerId: () => this.ownerName(),
    agentOf: (ownerId) => this.agentOf(ownerId),
    closeConnection: (catalogId, epoch) => this.closeQuietly(catalogId, epoch),
  });

  private readonly apiKeys = new McpApiKeyConnector({
    admission: this.admission,
    storage: this.ctx.storage,
    ownerId: () => this.ownerName(),
    credentials: (ownerId) => this.credentialsOf(ownerId),
    closeLive: (catalogId) =>
      this.connector.forget(catalogId, apiKeyCloseDeadlineMillis),
    connect: (completion) => this.setup.connectAfterConsent(completion),
  });

  private readonly disconnector = new McpDisconnector({
    catalog: this.catalog,
    ledger: this.ledger,
    entryQueue: this.entryQueue,
    connector: this.connector,
    storage: this.ctx.storage,
    send: this.guardedSend,
    ownerId: () => this.ownerName(),
    credentials: (ownerId) => this.credentialsOf(ownerId),
  });

  protected ownerName() {
    return this.ctx.id.name ?? "";
  }

  private async credentialsOf(ownerId: string) {
    this.keyring ??= parseSealKeyring(this.env.MCP_SEALING_KEYS);
    try {
      return new SealedCredentials(
        this.ctx.storage,
        await this.keyring,
        ownerId
      );
    } catch (error) {
      this.keyring = undefined;
      await runLogged(
        Effect.logError("The MCP sealing key is missing or invalid")
      );
      throw error;
    }
  }

  private agentOf(ownerId: string) {
    return personalAgentFor(
      this.env.PERSONAL_AGENT,
      OwnerIdSchema.make(ownerId)
    );
  }

  private async tellState(
    ownerId: string,
    catalogId: string,
    state: McpConnectionState
  ) {
    const agent = await this.agentOf(ownerId);
    await agent.receiveMcpConnectionState(catalogId, state);
  }

  private async tellStateQuietly(
    ownerId: string,
    catalogId: string,
    state: McpConnectionState
  ) {
    try {
      await this.tellState(ownerId, catalogId, state);
    } catch (error) {
      await runLogged(
        Effect.logWarning("The Personal Agent did not get the MCP state", error)
      );
    }
  }

  private async sendToolCopyAgainQuietly(catalogId: string, epoch: number) {
    try {
      await this.toolCopies.sendAgain(catalogId, epoch);
    } catch (error) {
      await runLogged(
        Effect.logWarning(
          "The Personal Agent did not get the MCP tool copy",
          error
        )
      );
    }
  }

  private async closeQuietly(catalogId: string, epoch: number) {
    try {
      await this.connector.close(catalogId, epoch);
    } catch (error) {
      await runLogged(
        Effect.logWarning("The MCP connection did not close", error)
      );
    }
  }

  async describeConsent(request: McpOAuthRequest): Promise<McpConsentOutcome> {
    const checked = await this.admission.check(request.catalogId);
    if (checked._tag === "Refused") {
      return { outcome: checked.outcome };
    }
    return checked.entry.signIn?._tag === "ApiKey"
      ? apiKeyConsentOf(checked.entry)
      : this.oauth.describeConsent(checked.entry, request);
  }

  startOAuth(request: McpOAuthRequest): Promise<McpOAuthStartOutcome> {
    return this.oauth.startOAuth(request);
  }

  connectWithApiKey(request: McpApiKeyRequest): Promise<McpApiKeyOutcome> {
    return this.apiKeys.connect(request);
  }

  completeOAuth(returned: McpOAuthCallback): Promise<McpCallbackOutcome> {
    return this.completer.complete(returned);
  }

  addConnection(
    catalogId: string,
    connectTimeoutMillis: number
  ): Promise<McpAddConnectionOutcome> {
    return this.setup.add(catalogId, connectTimeoutMillis);
  }

  callTool(request: McpCallRequest): Promise<McpCallOutcome> {
    return this.calls.callTool(request);
  }

  retryTool(request: McpRetryRequest): Promise<McpCallOutcome> {
    return this.calls.callTool(request, request.answer);
  }

  disconnect(catalogId: string) {
    return this.disconnector.disconnect(catalogId);
  }

  acknowledgeRemoval(catalogId: string): Promise<void> {
    return this.disconnector.acknowledgeRemoval(catalogId);
  }

  removeOwnerStorage(): Promise<void> {
    return this.disconnector.removeAll();
  }

  lastError(catalogId: string): Promise<McpLastError | undefined> {
    return this.ledger.lastErrorOf(catalogId);
  }

  refreshToolCatalog(
    catalogId: string,
    connectTimeoutMillis: number
  ): Promise<McpRefreshOutcome> {
    return this.toolCopies.refresh(
      catalogId,
      this.ownerName(),
      connectTimeoutMillis
    );
  }
}
