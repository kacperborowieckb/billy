import { Option } from "effect";

import { secretScrubberOf } from "../tracing/redactor.ts";
import type { LazyMcpClientManager } from "./lazy-mcp-client-manager.ts";
import type { AdmittedCall } from "./mcp-admitted-call.ts";
import { logMcpCallError } from "./mcp-call-log.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import type { McpConnectionHealth } from "./mcp-connection-health.ts";
import { isDeadlineError } from "./mcp-deadline-error.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import { resultOutcomeOf, toolCopyOf } from "./mcp-hub-results.ts";
import { listsExpectedMcpTool } from "./mcp-live-tool.ts";
import { guardedFetch } from "./mcp-outbound-guard.ts";
import type { FetchFunction } from "./mcp-outbound-guard.ts";
import { McpQueueHolds } from "./mcp-queue-holds.ts";
import { McpSdkServers, sdkIdOf } from "./mcp-sdk-servers.ts";
import { serverRegistrationOf } from "./mcp-server-registration.ts";
import { within } from "./mcp-within.ts";
import type { SealedCredentials } from "./sealed-credentials.ts";

const closeDeadlineMillis = 3000;

export interface McpServerConnectorDependencies {
  readonly manager: LazyMcpClientManager;
  readonly storage: DurableObjectStorage;
  readonly start: () => Promise<unknown>;
  readonly send: FetchFunction;
  readonly allowedOrigins: readonly string[];
  readonly credentials: (ownerId: string) => Promise<SealedCredentials>;
  readonly health: McpConnectionHealth;
}

export interface ConnectOptions {
  readonly timeoutMillis: number;
  readonly holdsEntryQueue?: boolean;
  readonly epoch?: number;
}

export class McpServerConnector {
  private readonly dependencies: McpServerConnectorDependencies;

  private readonly queueHolds = new McpQueueHolds();

  private readonly servers: McpSdkServers;

  private readonly apiKeyScrubbers = new Map<
    string,
    ReturnType<typeof secretScrubberOf>
  >();

  constructor(dependencies: McpServerConnectorDependencies) {
    this.dependencies = dependencies;
    this.servers = new McpSdkServers(
      dependencies.manager,
      dependencies.storage
    );
  }

  epochOf(catalogId: string) {
    return this.servers.epochOf(catalogId);
  }

  isLive(catalogId: string, epoch: number) {
    return (
      this.epochOf(catalogId) === epoch &&
      this.servers.isReady(sdkIdOf(catalogId, epoch))
    );
  }

  private async registerAndConnect(
    entry: McpCatalogEntry,
    ownerId: string,
    epoch: number
  ) {
    const { manager, send, allowedOrigins, credentials, health } =
      this.dependencies;
    const { catalogId } = entry;
    const sdkId = sdkIdOf(catalogId, epoch);
    const whileCurrent = <Value>(step: () => Promise<Value>) =>
      this.servers.whileCurrent(catalogId, epoch, step);
    const sealedCredentials = await whileCurrent(() => credentials(ownerId));
    if (entry.signIn?._tag === "ApiKey") {
      const apiKey = await whileCurrent(() =>
        sealedCredentials.apiKey(catalogId)
      );
      this.apiKeyScrubbers.set(
        catalogId,
        secretScrubberOf(apiKey === undefined ? [] : [apiKey.api_key])
      );
    }
    await whileCurrent(() => this.servers.dropStale(catalogId, sdkId));
    await whileCurrent(() => this.servers.track(catalogId, sdkId));
    await whileCurrent(() =>
      manager.registerServer(
        sdkId,
        serverRegistrationOf({
          credentials: sealedCredentials,
          send: guardedFetch(send, allowedOrigins),
          entry,
          ownerId,
          health,
          queueWaitsOnConnect: () => this.queueHolds.isHeld(catalogId),
        })
      )
    );
    const connected = await whileCurrent(() => manager.connectToServer(sdkId));
    if (connected.state !== "connected") {
      throw new Error("The MCP server is not connected");
    }
    const discovered = await whileCurrent(() =>
      manager.discoverIfConnected(sdkId)
    );
    if (discovered?.success !== true) {
      throw new Error("The MCP server did not list its tools");
    }
  }

  ensureConnected(
    entry: McpCatalogEntry,
    ownerId: string,
    {
      timeoutMillis,
      holdsEntryQueue = false,
      epoch = this.epochOf(entry.catalogId),
    }: ConnectOptions
  ): Promise<"connected" | "timed_out"> {
    if (!holdsEntryQueue) {
      return this.connectWhenNeeded(entry, ownerId, { timeoutMillis, epoch });
    }
    return this.whileQueueHeld(entry.catalogId, () =>
      this.connectWhenNeeded(entry, ownerId, { timeoutMillis, epoch })
    );
  }

  whileQueueHeld<Value>(catalogId: string, work: () => Promise<Value>) {
    return this.queueHolds.whileHeld(catalogId, work);
  }

  private async connectWhenNeeded(
    entry: McpCatalogEntry,
    ownerId: string,
    {
      timeoutMillis: connectTimeoutMillis,
      epoch = this.epochOf(entry.catalogId),
    }: ConnectOptions
  ): Promise<"connected" | "timed_out"> {
    const sdkId = sdkIdOf(entry.catalogId, epoch);
    await this.dependencies.start();
    if (this.isLive(entry.catalogId, epoch)) {
      return "connected";
    }
    const connected = await within(
      this.servers.connectOnce(entry.catalogId, sdkId, () =>
        this.registerAndConnect(entry, ownerId, epoch)
      ),
      connectTimeoutMillis
    );
    if (Option.isSome(connected)) {
      return "connected";
    }
    this.servers.retire(entry.catalogId, sdkId);
    return "timed_out";
  }

  private retireAtDeadline(catalogId: string, sdkId: string, error: unknown) {
    if (isDeadlineError(error)) {
      this.servers.retire(catalogId, sdkId);
    }
  }

  async refreshTools(
    entry: McpCatalogEntry,
    ownerId: string,
    { timeoutMillis, epoch = this.epochOf(entry.catalogId) }: ConnectOptions
  ): Promise<"refreshed" | "failed" | "timed_out"> {
    const sdkId = sdkIdOf(entry.catalogId, epoch);
    try {
      const connected = await this.connectWhenNeeded(entry, ownerId, {
        timeoutMillis,
        epoch,
      });
      if (connected === "timed_out") {
        return "timed_out";
      }
    } catch {
      return "failed";
    }
    try {
      const discovered =
        await this.dependencies.manager.discoverIfConnected(sdkId);
      return discovered?.success === true ? "refreshed" : "failed";
    } catch (error) {
      this.retireAtDeadline(entry.catalogId, sdkId, error);
      return "failed";
    }
  }

  close(catalogId: string, epoch: number) {
    return this.closeWhileQueueHeld(catalogId, epoch, closeDeadlineMillis);
  }

  closeWhileQueueHeld(
    catalogId: string,
    epoch: number,
    deadlineMillis: number
  ) {
    const sdkId = sdkIdOf(catalogId, epoch);
    return this.whileQueueHeld(catalogId, () =>
      this.servers.closeWithin(catalogId, sdkId, deadlineMillis)
    );
  }

  async forget(catalogId: string, deadlineMillis: number) {
    const closedEpoch = this.epochOf(catalogId);
    const closedSdkId = sdkIdOf(catalogId, closedEpoch);
    const running = this.servers.connectOf(closedSdkId);
    this.servers.retire(catalogId, closedSdkId);
    if (running !== undefined) {
      await within(
        running.catch(() => null),
        deadlineMillis
      ).catch(() => null);
    }
    await this.closeWhileQueueHeld(catalogId, closedEpoch, deadlineMillis);
  }

  private withoutApiKey<Value>(catalogId: string, value: Value) {
    const scrubber = this.apiKeyScrubbers.get(catalogId);
    return scrubber === undefined
      ? value
      : (scrubber.redactDeep(value) as Value);
  }

  private copiesOfListed(
    catalogId: string,
    tools: readonly Parameters<typeof toolCopyOf>[0][]
  ) {
    return this.withoutApiKey(catalogId, tools.map(toolCopyOf));
  }

  toolCopiesOf(catalogId: string, epoch: number) {
    return this.copiesOfListed(
      catalogId,
      this.dependencies.manager.listTools({
        serverId: sdkIdOf(catalogId, epoch),
      })
    );
  }

  async callTool(
    entry: McpCatalogEntry,
    ownerId: string,
    { request, epoch }: AdmittedCall
  ): Promise<McpCallOutcome> {
    const calledSdkId = sdkIdOf(request.catalogId, epoch);
    if (this.epochOf(request.catalogId) !== epoch) {
      return { _tag: "Failed", reason: "not_connected" };
    }
    try {
      if (
        (await this.ensureConnected(entry, ownerId, {
          timeoutMillis: request.connectTimeoutMillis,
          epoch,
        })) === "timed_out"
      ) {
        return { _tag: "Failed", reason: "timed_out" };
      }
    } catch (error) {
      await logMcpCallError(request, error);
      return { _tag: "Failed", reason: "failed" };
    }
    const refused = await this.refusalByLiveTools({ request, epoch });
    if (refused !== undefined) {
      return refused;
    }
    if (this.epochOf(request.catalogId) !== epoch) {
      return { _tag: "Failed", reason: "not_connected" };
    }
    return this.callConnected(request, calledSdkId);
  }

  private async refusalByLiveTools({
    request,
    epoch,
  }: AdmittedCall): Promise<McpCallOutcome | undefined> {
    const sdkId = sdkIdOf(request.catalogId, epoch);
    try {
      const listed = await within(
        this.dependencies.manager.relistTools(
          sdkId,
          request.connectTimeoutMillis
        ),
        request.connectTimeoutMillis
      );
      if (Option.isNone(listed)) {
        this.servers.retire(request.catalogId, sdkId);
        return { _tag: "Failed", reason: "timed_out" };
      }
      const expected = await listsExpectedMcpTool(
        this.copiesOfListed(request.catalogId, listed.value),
        request
      );
      return expected
        ? undefined
        : { _tag: "Failed", reason: "definition_changed" };
    } catch (error) {
      this.retireAtDeadline(request.catalogId, sdkId, error);
      await logMcpCallError(request, error);
      return { _tag: "Failed", reason: "failed" };
    }
  }

  private async callConnected(
    request: AdmittedCall["request"],
    calledSdkId: string
  ): Promise<McpCallOutcome> {
    try {
      const result = await within(
        this.dependencies.manager.callTool(
          {
            serverId: calledSdkId,
            name: request.tool,
            arguments: { ...request.arguments },
          },
          { timeout: request.callTimeoutMillis }
        ),
        request.callTimeoutMillis
      );
      if (Option.isNone(result)) {
        this.servers.retire(request.catalogId, calledSdkId);
        return { _tag: "Failed", reason: "timed_out" };
      }
      return resultOutcomeOf(
        this.withoutApiKey(request.catalogId, result.value)
      );
    } catch (error) {
      this.retireAtDeadline(request.catalogId, calledSdkId, error);
      await logMcpCallError(request, error);
      return { _tag: "Failed", reason: "failed" };
    }
  }
}
