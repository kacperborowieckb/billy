import { ProtocolError } from "@modelcontextprotocol/client";
import { Option } from "effect";

import { secretScrubberOf } from "../tracing/redactor.ts";
import type { LazyMcpClientManager } from "./lazy-mcp-client-manager.ts";
import type { AdmittedCall } from "./mcp-admitted-call.ts";
import { logMcpCallError } from "./mcp-call-log.ts";
import {
  callOutcomeOf,
  definitionForCallOf,
  outcomeWithoutSecret,
} from "./mcp-call-outcome.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { changedDefinitionOutcomeOf } from "./mcp-changed-definition.ts";
import type { McpConnectionHealth } from "./mcp-connection-health.ts";
import { isDeadlineError } from "./mcp-deadline-error.ts";
import type { McpCallOutcome, McpInputAnswer } from "./mcp-hub-contract.ts";
import { toolCopyOf } from "./mcp-hub-results.ts";
import { listsExpectedMcpTool } from "./mcp-live-tool.ts";
import { guardedFetch } from "./mcp-outbound-guard.ts";
import type { FetchFunction } from "./mcp-outbound-guard.ts";
import { McpQueueHolds } from "./mcp-queue-holds.ts";
import { McpSdkServers, sdkIdOf } from "./mcp-sdk-servers.ts";
import { serverRegistrationOf } from "./mcp-server-registration.ts";
import { within } from "./mcp-within.ts";
import type { SealedCredentials } from "./sealed-credentials.ts";

const closeDeadlineMillis = 3000;

const formElicitationCapability = {
  "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
};

type CallParams = Parameters<LazyMcpClientManager["callTool"]>[0];

type ListedTool = Awaited<
  ReturnType<LazyMcpClientManager["relistTools"]>
>[number];

const retryFieldsOf = ({
  inputKey,
  requestState,
  response,
}: McpInputAnswer) => ({
  inputResponses: { [inputKey]: response },
  ...(requestState === undefined ? {} : { requestState }),
});

const refusedWith = (outcome: McpCallOutcome) =>
  ({ _tag: "Refused", outcome }) as const;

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

const maxCauseDepth = 8;

const serverRefusalIn = (
  error: unknown,
  depth = 0
): ProtocolError | undefined => {
  if (ProtocolError.isInstance(error)) {
    return error;
  }
  return depth < maxCauseDepth &&
    typeof error === "object" &&
    error !== null &&
    "cause" in error
    ? serverRefusalIn(error.cause, depth + 1)
    : undefined;
};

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

  private outcomeWithoutApiKey(catalogId: string, outcome: McpCallOutcome) {
    return outcomeWithoutSecret(outcome, (value) =>
      this.withoutApiKey(catalogId, value)
    );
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
    { request, epoch, answer }: AdmittedCall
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
    const checked = await this.liveToolOf({ request, epoch });
    if (checked._tag === "Refused") {
      return checked.outcome;
    }
    if (this.epochOf(request.catalogId) !== epoch) {
      return { _tag: "Failed", reason: "not_connected" };
    }
    return this.callConnected(
      { request, epoch, answer },
      { sdkId: calledSdkId, liveTool: checked.liveTool }
    );
  }

  private async liveToolOf({
    request,
    epoch,
  }: AdmittedCall): Promise<
    | { readonly _tag: "Refused"; readonly outcome: McpCallOutcome }
    | { readonly _tag: "Expected"; readonly liveTool: ListedTool | undefined }
  > {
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
        return refusedWith({ _tag: "Failed", reason: "timed_out" });
      }
      const liveCopies = this.copiesOfListed(request.catalogId, listed.value);
      if (await listsExpectedMcpTool(liveCopies, request)) {
        return {
          _tag: "Expected",
          liveTool: listed.value.find(({ name }) => name === request.tool),
        };
      }
      return refusedWith(changedDefinitionOutcomeOf(liveCopies, request.tool));
    } catch (error) {
      this.retireAtDeadline(request.catalogId, sdkId, error);
      await logMcpCallError(request, error);
      return refusedWith({ _tag: "Failed", reason: "failed" });
    }
  }

  private callParamsOf(
    { request, answer }: AdmittedCall,
    sdkId: string
  ): CallParams | undefined {
    const speaksModernEra = this.dependencies.manager.speaksModernEra(sdkId);
    if (answer !== undefined && !speaksModernEra) {
      return undefined;
    }
    return {
      serverId: sdkId,
      name: request.tool,
      arguments: { ...request.arguments },
      ...(speaksModernEra ? { _meta: formElicitationCapability } : {}),
      ...(answer === undefined ? {} : retryFieldsOf(answer)),
    };
  }

  private async callConnected(
    call: AdmittedCall,
    {
      sdkId: calledSdkId,
      liveTool,
    }: { readonly sdkId: string; readonly liveTool: ListedTool | undefined }
  ): Promise<McpCallOutcome> {
    const { request } = call;
    const params = this.callParamsOf(call, calledSdkId);
    if (params === undefined) {
      return { _tag: "Failed", reason: "failed" };
    }
    try {
      const result = await within(
        this.dependencies.manager.callTool(params, {
          timeout: request.callTimeoutMillis,
          allowInputRequired: true,
          ...(liveTool === undefined
            ? {}
            : { toolDefinition: definitionForCallOf(liveTool) }),
        }),
        request.callTimeoutMillis
      );
      if (Option.isNone(result)) {
        this.servers.retire(request.catalogId, calledSdkId);
        return { _tag: "Failed", reason: "timed_out" };
      }
      return this.outcomeWithoutApiKey(
        request.catalogId,
        callOutcomeOf(result.value, request.arguments)
      );
    } catch (error) {
      this.retireAtDeadline(request.catalogId, calledSdkId, error);
      await logMcpCallError(request, error);
      const refusal = serverRefusalIn(error);
      return refusal === undefined
        ? { _tag: "Failed", reason: "failed" }
        : this.outcomeWithoutApiKey(request.catalogId, {
            _tag: "Result",
            isError: true,
            text: refusal.message,
            structured: null,
          });
    }
  }
}
