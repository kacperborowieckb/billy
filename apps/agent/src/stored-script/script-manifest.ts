import { Effect, Predicate, Result, Schema } from "effect";

import type { FrozenVersion } from "../approval/frozen-version.ts";
import { grantBoundsWords } from "../approval/grant-bound-words.ts";
import { GrantBoundSchema, isInsideBounds } from "../approval/grant-bound.ts";
import type { BoundContext, GrantBound } from "../approval/grant-bound.ts";
import {
  confiningBoundsOf,
  RequestedBoundSchema,
} from "../approval/grant-request.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { boundOfChecked } from "../mcp/mcp-grant-request.ts";
import type { GrantRequestServices } from "../mcp/mcp-grant-request.ts";
import { mcpToolKindOf } from "../mcp/mcp-tool-kind.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { mcpCopyOf } from "../mcp/mcp-tool-services.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";

export const ManifestToolInputSchema = Schema.Struct({
  connection: Schema.String,
  tool: Schema.String,
  bounds: Schema.optionalKey(
    Schema.Record(Schema.String, RequestedBoundSchema)
  ),
});

export type ManifestToolInput = typeof ManifestToolInputSchema.Type;

export const ManifestInputSchema = Schema.NonEmptyArray(
  ManifestToolInputSchema
);

const ManifestToolSchema = Schema.Struct({
  connection: Schema.String,
  tool: Schema.String,
  service: Schema.String,
  bounds: Schema.Array(GrantBoundSchema),
});

export type ManifestTool = typeof ManifestToolSchema.Type;

export const ScriptManifestSchema = Schema.Array(ManifestToolSchema);

export type ScriptManifest = typeof ScriptManifestSchema.Type;

const ManifestJsonSchema = Schema.fromJsonString(ScriptManifestSchema);

export const encodeScriptManifest = Schema.encodeSync(ManifestJsonSchema);

export const decodeScriptManifest =
  Schema.decodeUnknownSync(ManifestJsonSchema);

const failed = (message: string) => new ToolFailed({ message });

const frozenToolOf = Effect.fnUntraced(function* frozenToolOf(
  services: GrantRequestServices,
  eventId: string,
  { connection, tool, bounds = {} }: ManifestToolInput
) {
  const entry = mcpEntryOf(services.catalog, connection);
  if (entry === undefined) {
    return yield* failed(
      `There is no MCP Connection with the id ${JSON.stringify(connection)}.`
    );
  }
  if (services.states.get(connection) !== "ready") {
    return yield* failed(`${entry.displayName} is not connected and ready.`);
  }
  const copy = mcpCopyOf(services.copies, connection, tool);
  if (copy === undefined) {
    return yield* failed(`${entry.displayName} has no tool ${tool}.`);
  }
  if (mcpToolKindOf(entry, { tool: copy, args: {} }) === "read") {
    return yield* failed(
      `${entry.displayName} ${tool} only reads. Declare reads in read, and list only tools that change something in tools.`
    );
  }
  const declared = mcpCatalogToolOf(entry, tool)?.grantBounds ?? {};
  const checked = confiningBoundsOf(declared, bounds);
  if (Result.isFailure(checked)) {
    return yield* failed(`${entry.displayName} ${tool}: ${checked.failure}.`);
  }
  const frozenBounds = yield* Effect.forEach(checked.success, (item) =>
    boundOfChecked(
      services,
      { eventId, grantable: { entry, declared } },
      item
    ).pipe(
      Effect.mapError((failure) =>
        failed(`${entry.displayName} ${tool}: ${failure.message}`)
      )
    )
  );
  return {
    connection,
    tool,
    service: entry.displayName,
    bounds: frozenBounds,
  } satisfies ManifestTool;
});

const isSameTool = (
  first: Pick<ManifestTool, "connection" | "tool">,
  second: Pick<ManifestTool, "connection" | "tool">
) => first.connection === second.connection && first.tool === second.tool;

export const frozenManifestOf = Effect.fnUntraced(function* frozenManifestOf(
  services: GrantRequestServices,
  eventId: string,
  tools: readonly ManifestToolInput[]
) {
  const frozen: ManifestTool[] = [];
  for (const tool of tools) {
    if (frozen.some((known) => isSameTool(known, tool))) {
      return yield* failed(
        `tools names ${tool.connection} ${tool.tool} twice. Name each tool once.`
      );
    }
    frozen.push(yield* frozenToolOf(services, eventId, tool));
  }
  return frozen satisfies ScriptManifest;
});

export const manifestToolWords = ({ service, tool, bounds }: ManifestTool) =>
  bounds.length === 0
    ? `${service} ${tool}`
    : `${service} ${tool} (${grantBoundsWords(bounds)})`;

export const manifestWords = (manifest: ScriptManifest) =>
  manifest.map(manifestToolWords).join("; ");

interface IntentCall {
  readonly connection: string | undefined;
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
}

const intentCallOf = (toolName: string, input: unknown) => {
  if (toolName !== callMcpToolToolName || !Predicate.isObject(input)) {
    return;
  }
  const {
    connection,
    tool,
    arguments: args,
  } = input as Readonly<Record<string, unknown>>;
  if (!Predicate.isString(tool)) {
    return;
  }
  return {
    connection: Predicate.isString(connection) ? connection : undefined,
    tool,
    args: Predicate.isObject(args)
      ? (args as Readonly<Record<string, unknown>>)
      : {},
  } satisfies IntentCall;
};

export const outsideManifestReason = (toolName: string) =>
  `The approved Stored Script may not call ${toolName} with these values, so code refused it.`;

const manifestToolOfCall = (
  manifest: ScriptManifest,
  call: IntentCall | undefined
) =>
  call?.connection === undefined
    ? undefined
    : manifest.find((tool) =>
        isSameTool(tool, { connection: call.connection ?? "", tool: call.tool })
      );

const heldArgumentsOfBounds = (bounds: readonly GrantBound[]) =>
  new Set(
    bounds.flatMap((bound) =>
      bound._tag === "ExactValues" || bound._tag === "Container"
        ? [`arguments.${bound.argument}`]
        : []
    )
  );

export const manifestFrozenVersion = (
  manifest: ScriptManifest,
  context: BoundContext
): FrozenVersion => {
  const insideOf = (toolName: string, input: unknown) => {
    const call = intentCallOf(toolName, input);
    const tool = manifestToolOfCall(manifest, call);
    return tool !== undefined &&
      call !== undefined &&
      isInsideBounds(tool.bounds, call.args, context)
      ? tool
      : undefined;
  };
  return {
    refusalOf: ({ toolName, input }) =>
      insideOf(toolName, input) === undefined
        ? outsideManifestReason(intentCallOf(toolName, input)?.tool ?? toolName)
        : undefined,
    heldArgumentsOf: ({ toolName, input }) => {
      const tool = insideOf(toolName, input);
      return tool === undefined
        ? new Set<string>()
        : heldArgumentsOfBounds(tool.bounds);
    },
  };
};

export const firstIntentOutside = <
  Intent extends { readonly tool: string; readonly input: unknown },
>(
  manifest: ScriptManifest,
  context: BoundContext,
  intents: readonly Intent[]
) => {
  const frozenVersion = manifestFrozenVersion(manifest, context);
  return intents.find(
    ({ tool, input }) =>
      frozenVersion.refusalOf({ toolName: tool, input }) !== undefined
  );
};
