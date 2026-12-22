import type { DateTime, Option } from "effect";
import { Effect } from "effect";

import type { CallClass, OwnerTap } from "../approval/call-class.ts";
import type { CallDraftRequest } from "../approval/draft-insert.ts";
import type { Outbox } from "../approval/outbox.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { Journal } from "../journal/journal.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { McpConnectionState } from "../personal-agent/storage-values.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { ToolChange } from "../receipt/tool-change.ts";
import type { Redactor } from "../tracing/redactor.ts";
import { mcpMarkedCallClassOf } from "./mcp-always-ask.ts";
import type { McpToolKind } from "./mcp-annotation-kind.ts";
import { missingMcpArgumentOf } from "./mcp-argument-requirement.ts";
import {
  mcpArgumentProblemOf,
  unknownMcpArgumentsOf,
} from "./mcp-arguments.ts";
import type { UnknownMcpArguments } from "./mcp-arguments.ts";
import { hasOnlyBoundedMcpArguments } from "./mcp-bounded-arguments.ts";
import {
  isPinnedMcpTool,
  mcpCatalogToolOf,
  mcpEntryOf,
} from "./mcp-catalog.ts";
import type {
  McpCatalog,
  McpCatalogEntry,
  McpCatalogTool,
} from "./mcp-catalog.ts";
import type { McpConnections } from "./mcp-connections.ts";
import type { ContainerReads } from "./mcp-container-reads.ts";
import { mcpEarlierStateKeyOf } from "./mcp-earlier-read.ts";
import type { McpEarlierState } from "./mcp-earlier-read.ts";
import type { McpHubPort, McpRevocation } from "./mcp-hub-contract.ts";
import { isReversibleMcpCall } from "./mcp-inverse-call.ts";
import { mcpCallFingerprintOf } from "./mcp-tool-fingerprint.ts";
import type { FingerprintedMcpToolCopy } from "./mcp-tool-fingerprint.ts";
import { mcpToolKindOf } from "./mcp-tool-kind.ts";
import { findMcpToolsToolName } from "./mcp-tool-names.ts";

export interface McpToolServices {
  readonly catalog: McpCatalog;
  readonly isSetUp: (entry: McpCatalogEntry) => boolean;
  readonly states: ReadonlyMap<string, McpConnectionState>;
  readonly signIns: ReadonlyMap<string, string>;
  readonly copies: ReadonlyMap<string, readonly FingerprintedMcpToolCopy[]>;
  readonly readIds: ReadonlyMap<string, ReadonlySet<string>>;
  readonly rememberReadIds: McpConnections["Service"]["rememberReadIds"];
  readonly containerReads: ContainerReads;
  readonly earlierStates: Map<string, McpEarlierState>;
  readonly unchangedOwnItems: Set<string>;
  readonly ownItemVersionOf: McpConnections["Service"]["ownItemVersionOf"];
  readonly keepOwnItem: McpConnections["Service"]["keepOwnItem"];
  readonly hub: McpHubPort["Service"];
  readonly recordUndo: ChangeUndos["Service"]["record"];
  readonly queueSend: Outbox["Service"]["queue"];
  readonly requestConnect: McpConnections["Service"]["requestConnect"];
  readonly removeConnection: (
    catalogId: string,
    revocation: McpRevocation
  ) => Effect.Effect<void>;
  readonly draftServerQuestion: (
    request: CallDraftRequest
  ) => Effect.Effect<DraftApproval>;
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone>>;
  readonly journal: Journal["Service"];
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
  readonly behavior: Pick<
    BehaviorConfig,
    | "pendingApprovalExpiryMillis"
    | "mcpApprovalReadTimeoutMillis"
    | "mcpCallTimeoutMillis"
    | "mcpConnectTimeoutMillis"
    | "mcpResultMaxCharacters"
    | "outboxDelayMillis"
  >;
}

export const stateText: Readonly<Record<McpConnectionState, string>> = {
  authenticating: "waiting for the Owner to sign in",
  ready: "ready",
  failed: "not working",
  needs_sign_in: "in need of a new sign-in by the Owner",
};

export const reconnectInstruction =
  "The task that needed it is not done. Code adds a Reconnect button to your message. Tell the Owner that the task is not done and that they can tap the button to sign in again. Never say that it is done.";

export const connectionDescription =
  "The catalog id of the MCP Connection, as listed in the Owner Context Block.";

const knownConnectionNames = (catalog: McpCatalog) =>
  catalog.map((entry) => entry.catalogId).join(", ");

export const entryOrFail = (catalog: McpCatalog, catalogId: string) => {
  const entry = mcpEntryOf(catalog, catalogId);
  return entry === undefined
    ? Effect.fail(
        new ToolFailed({
          message: `There is no MCP Connection with the id ${JSON.stringify(catalogId)}. The known ids are: ${knownConnectionNames(catalog) || "none"}.`,
        })
      )
    : Effect.succeed(entry);
};

export const stateOrFail = (
  services: Pick<McpToolServices, "states">,
  entry: McpCatalogEntry
): Effect.Effect<McpConnectionState, ToolFailed> => {
  const state = services.states.get(entry.catalogId);
  return state === undefined
    ? Effect.fail(
        new ToolFailed({
          message: `${entry.displayName} is not connected. Tell the Owner that it is not connected.`,
        })
      )
    : Effect.succeed(state);
};

export const mcpCopyOf = (
  copies: McpToolServices["copies"],
  catalogId: string,
  toolName: string
) => copies.get(catalogId)?.find((tool) => tool.name === toolName);

export interface McpCallInput {
  readonly connection: string;
  readonly tool: string;
  readonly arguments?: Readonly<Record<string, unknown>> | undefined;
}

export type CallServices = Pick<
  McpToolServices,
  "catalog" | "copies" | "states"
> &
  Partial<Pick<McpToolServices, "earlierStates">>;

export const mcpEarlierStateOfCall = (
  services: Partial<Pick<McpToolServices, "earlierStates">>,
  input: McpCallInput
) => services.earlierStates?.get(mcpEarlierStateKeyOf(input));

export const isBoundedMcpCall = (
  services: Pick<McpToolServices, "catalog" | "copies" | "readIds">,
  input: McpCallInput
) => {
  const entry = mcpEntryOf(services.catalog, input.connection);
  const copy = mcpCopyOf(services.copies, input.connection, input.tool);
  return (
    entry !== undefined &&
    copy !== undefined &&
    hasOnlyBoundedMcpArguments({
      entry,
      copy,
      args: input.arguments ?? {},
      isReadId: (id) =>
        services.readIds.get(input.connection)?.has(id) === true,
    })
  );
};

export const expectedMcpFingerprintOf = (
  services: Pick<McpToolServices, "copies">,
  input: McpCallInput
) => {
  const copy = mcpCopyOf(services.copies, input.connection, input.tool);
  return copy === undefined ? undefined : mcpCallFingerprintOf(copy);
};

const unknownArgumentsRefusalOf = (
  copy: FingerprintedMcpToolCopy,
  { unknown, declared }: UnknownMcpArguments,
  reviewed: boolean
) => {
  const refused = `${copy.name} has no argument named ${unknown.join(", ")}, so the call was refused.`;
  return reviewed
    ? `${refused} Its arguments are: ${declared.join(", ") || "none"}. Use only these names and try again.`
    : `${refused} Call ${findMcpToolsToolName} with the exact tool name as the query to get its input schema. Then use only the names in it.`;
};

interface ArgumentCheck {
  readonly listed: McpCatalogTool | undefined;
  readonly copy: FingerprintedMcpToolCopy;
  readonly args: Readonly<Record<string, unknown>>;
  readonly reviewed: boolean;
}

const argumentRefusalOf = ({ listed, copy, args, reviewed }: ArgumentCheck) => {
  const unknown = unknownMcpArgumentsOf(copy.inputSchema, args);
  if (unknown !== undefined) {
    return unknownArgumentsRefusalOf(copy, unknown, reviewed);
  }
  const problem = mcpArgumentProblemOf(copy.inputSchema, args);
  if (problem !== undefined) {
    return `The arguments do not match the input schema of ${copy.name}, so the call was refused: ${problem}. Fix the arguments and try again.`;
  }
  const missing = missingMcpArgumentOf(listed?.argumentRequirement, args);
  return missing === undefined
    ? undefined
    : `${copy.name} needs the argument ${missing.argument} when ${missing.selector} is ${missing.selected}, so the call was refused. Fix the arguments and try again.`;
};

export const callRefusalOf = (
  services: CallServices,
  input: McpCallInput
): string | undefined => {
  const entry = mcpEntryOf(services.catalog, input.connection);
  if (entry === undefined) {
    return `There is no MCP Connection with the id ${JSON.stringify(input.connection)}. The known ids are: ${knownConnectionNames(services.catalog) || "none"}.`;
  }
  const state = services.states.get(entry.catalogId);
  if (state === undefined) {
    return `${entry.displayName} is not connected. Tell the Owner that it is not connected.`;
  }
  if (state !== "ready") {
    return `${entry.displayName} is ${stateText[state]}. ${reconnectInstruction}`;
  }
  const copy = mcpCopyOf(services.copies, input.connection, input.tool);
  if (copy === undefined) {
    return `${entry.displayName} has no tool named ${JSON.stringify(input.tool)}. Use ${findMcpToolsToolName}.`;
  }
  return argumentRefusalOf({
    listed: mcpCatalogToolOf(entry, input.tool),
    copy,
    args: input.arguments ?? {},
    reviewed: isPinnedMcpTool(entry, copy),
  });
};

export const mcpCallKind = (
  services: CallServices,
  input: McpCallInput
): McpToolKind => {
  const entry = mcpEntryOf(services.catalog, input.connection);
  const copy = mcpCopyOf(services.copies, input.connection, input.tool);
  if (
    entry === undefined ||
    copy === undefined ||
    callRefusalOf(services, input) !== undefined
  ) {
    return "read";
  }
  return mcpToolKindOf(entry, { tool: copy, args: input.arguments ?? {} });
};

export const pinnedMcpCopyOf = (
  services: Pick<McpToolServices, "copies">,
  entry: McpCatalogEntry,
  tool: string
) => {
  const copy = mcpCopyOf(services.copies, entry.catalogId, tool);
  return copy !== undefined && isPinnedMcpTool(entry, copy) ? copy : undefined;
};

export const usableMcpInverseOf = (
  services: Pick<McpToolServices, "copies">,
  entry: McpCatalogEntry,
  tool: string
) => {
  const inverse = mcpCatalogToolOf(entry, tool)?.inverse;
  return inverse !== undefined &&
    pinnedMcpCopyOf(services, entry, tool) !== undefined &&
    pinnedMcpCopyOf(services, entry, inverse.tool) !== undefined
    ? inverse
    : undefined;
};

export const reversibleMcpInverseOf = (
  services: CallServices,
  entry: McpCatalogEntry,
  input: McpCallInput
) => {
  const inverse = usableMcpInverseOf(services, entry, input.tool);
  return inverse !== undefined &&
    isReversibleMcpCall(inverse, {
      args: input.arguments ?? {},
      target: mcpCatalogToolOf(entry, inverse.tool)?.pinnedDefinition
        ?.inputSchema,
      earlier: mcpEarlierStateOfCall(services, input),
    })
    ? inverse
    : undefined;
};

const mcpClassOfWrite = (
  services: CallServices,
  input: McpCallInput,
  kind: McpToolKind
): CallClass => {
  const entry = mcpEntryOf(services.catalog, input.connection);
  if (entry === undefined) {
    return "Lasting";
  }
  const listed = mcpCatalogToolOf(entry, input.tool);
  const marked =
    listed === undefined
      ? undefined
      : mcpMarkedCallClassOf(listed, input.arguments ?? {});
  if (marked !== undefined) {
    return marked;
  }
  return kind === "write" &&
    reversibleMcpInverseOf(services, entry, input) !== undefined
    ? "Undoable"
    : "Lasting";
};

export const mcpCallClass = (
  services: CallServices,
  input: McpCallInput
): CallClass => {
  const kind = mcpCallKind(services, input);
  if (kind === "read") {
    return "Read";
  }
  return kind === "blocked"
    ? "Blocked"
    : mcpClassOfWrite(services, input, kind);
};

export const mcpCallOwnerTap = (
  services: CallServices,
  input: McpCallInput
): OwnerTap | undefined =>
  mcpCallKind(services, input) === "destructive" ? "BeforeEveryRun" : undefined;

export const mcpCallChangeOf = (
  services: CallServices,
  input: McpCallInput
): ToolChange | undefined => {
  const entry = mcpEntryOf(services.catalog, input.connection);
  const copy = mcpCopyOf(services.copies, input.connection, input.tool);
  if (entry === undefined || copy === undefined) {
    return;
  }
  const kind = mcpToolKindOf(entry, {
    tool: copy,
    args: input.arguments ?? {},
  });
  return kind === "read"
    ? undefined
    : { words: "change in a connected service" };
};
