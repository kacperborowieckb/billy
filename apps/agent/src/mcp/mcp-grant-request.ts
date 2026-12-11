import { Effect, Option, Predicate, Result } from "effect";

import { grantBoundsWords } from "../approval/grant-bound-words.ts";
import type { GrantBound, GrantBounds } from "../approval/grant-bound.ts";
import { checkedBoundsOf } from "../approval/grant-request.ts";
import type {
  CheckedBound,
  ContainerName,
  RequestedBounds,
} from "../approval/grant-request.ts";
import { grantKindOf } from "../approval/grant.ts";
import type { GrantOffer } from "../approval/grant.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { neverGranted } from "./mcp-call-grant.ts";
import { journalMcpCall } from "./mcp-call-journal.ts";
import { statusOf } from "./mcp-call-result.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { mcpContainerIdOf } from "./mcp-earlier-read.ts";
import type { McpContainerLookup, McpGrantBounds } from "./mcp-grant-bounds.ts";
import { mcpResultObjectOf, mcpValueAt } from "./mcp-result-path.ts";
import {
  callRefusalOf,
  expectedMcpFingerprintOf,
  mcpCallKind,
  pinnedMcpCopyOf,
} from "./mcp-tool-services.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

export type GrantRequestServices = Pick<
  McpToolServices,
  "catalog" | "copies" | "states" | "hub" | "journal" | "behavior"
>;

export interface GrantRequest {
  readonly connection: string;
  readonly tool: string;
  readonly bounds: RequestedBounds;
}

export interface RequestedGrant {
  readonly catalogId: string;
  readonly tool: string;
  readonly service: string;
  readonly offer: GrantOffer;
}

export const noGrantMadeNote =
  "No card was made and nothing is allowed. Tell the Owner why in one short line. When a value is missing from their words, ask them to say it exactly, for example the calendar name, the days, and times like 17:00.";

const refused = (reason: string) =>
  new ToolFailed({ message: `${reason}. ${noGrantMadeNote}` });

export interface GrantableTool {
  readonly entry: McpCatalogEntry;
  readonly declared: McpGrantBounds;
}

const grantableToolOf = (
  services: GrantRequestServices,
  { connection, tool }: GrantRequest
): Result.Result<GrantableTool, string> => {
  const entry = mcpEntryOf(services.catalog, connection);
  if (entry === undefined) {
    return Result.fail(`There is no MCP Connection with the id ${connection}`);
  }
  const listed = mcpCatalogToolOf(entry, tool);
  if (
    listed?.grantBounds === undefined ||
    listed.outcome === undefined ||
    neverGranted(listed, {})
  ) {
    return Result.fail(
      `${entry.displayName} ${tool} cannot be allowed without asking`
    );
  }
  if (services.states.get(entry.catalogId) !== "ready") {
    return Result.fail(`${entry.displayName} is not connected and ready`);
  }
  if (pinnedMcpCopyOf(services, entry, tool) === undefined) {
    return Result.fail(
      `The definition of ${entry.displayName} ${tool} changed, so it cannot be allowed without asking now`
    );
  }
  return Result.succeed({ entry, declared: listed.grantBounds });
};

const sameName = (first: string, second: string) =>
  first.normalize("NFKC").trim().toLowerCase() ===
  second.normalize("NFKC").trim().toLowerCase();

interface FoundContainer {
  readonly id: string;
  readonly name: string;
}

const textAt = (item: unknown, field: string | undefined) => {
  const value =
    field !== undefined && Predicate.isObject(item)
      ? (item as Readonly<Record<string, unknown>>)[field]
      : null;
  return Predicate.isString(value) ? value : undefined;
};

export const containersNamed = (
  lookup: McpContainerLookup,
  content: unknown,
  name: string
): Result.Result<readonly FoundContainer[], "unreadable" | "incomplete"> => {
  const items = mcpValueAt(content, lookup.items);
  if (!Array.isArray(items)) {
    return Result.fail("unreadable");
  }
  if (
    lookup.nextPage !== undefined &&
    (textAt(content, lookup.nextPage) ?? "") !== ""
  ) {
    return Result.fail("incomplete");
  }
  return Result.succeed(
    items.flatMap((item): FoundContainer[] => {
      const id = textAt(item, lookup.id);
      const itemName = textAt(item, lookup.name);
      if (id === undefined || itemName === undefined) {
        return [];
      }
      if (!sameName(itemName, name)) {
        return [];
      }
      const parent = textAt(item, lookup.parent);
      return [
        {
          id,
          name: parent === undefined ? itemName : `${itemName} in ${parent}`,
        },
      ];
    })
  );
};

const lookupArgumentsOf = (lookup: McpContainerLookup, name: string) =>
  lookup.nameArgument === undefined
    ? (lookup.arguments ?? {})
    : { ...lookup.arguments, [lookup.nameArgument]: name };

interface ContainerSearch {
  readonly eventId: string;
  readonly entry: McpCatalogEntry;
  readonly lookup: McpContainerLookup;
  readonly container: ContainerName;
  readonly storedIdOf: (id: string) => string;
}

const lookedUpContainer = Effect.fnUntraced(function* lookedUpContainer(
  services: GrantRequestServices,
  { eventId, entry, lookup, container, storedIdOf }: ContainerSearch
) {
  const call = {
    connection: entry.catalogId,
    tool: lookup.tool,
    arguments: lookupArgumentsOf(lookup, container.name),
  };
  const refusal = callRefusalOf(services, call);
  const expectedFingerprint = expectedMcpFingerprintOf(services, call);
  if (
    refusal !== undefined ||
    expectedFingerprint === undefined ||
    mcpCallKind(services, call) !== "read"
  ) {
    return yield* refused(
      `Code could not read the ${container.label}s of ${entry.displayName}`
    );
  }
  const outcome = yield* services.hub.callTool({
    catalogId: entry.catalogId,
    tool: lookup.tool,
    arguments: call.arguments,
    expectedFingerprint,
    connectTimeoutMillis: services.behavior.mcpConnectTimeoutMillis,
    callTimeoutMillis: services.behavior.mcpCallTimeoutMillis,
  });
  yield* journalMcpCall(services.journal, {
    _tag: "McpToolCalled",
    eventId,
    catalogId: entry.catalogId,
    tool: lookup.tool,
    callClass: "Read",
    status: statusOf(outcome),
  });
  const content =
    outcome._tag === "Result" && !outcome.isError
      ? mcpResultObjectOf(outcome)
      : Option.none();
  const found = Option.isSome(content)
    ? containersNamed(lookup, content.value, container.name)
    : Result.fail("unreadable" as const);
  if (Result.isFailure(found)) {
    return yield* refused(
      found.failure === "incomplete"
        ? `${entry.displayName} has too many ${container.label}s to find one by name`
        : `Code could not read the ${container.label}s of ${entry.displayName}`
    );
  }
  const [only, ...others] = found.success;
  if (only === undefined) {
    return yield* refused(
      `${entry.displayName} has no ${container.label} named ${JSON.stringify(container.name)}`
    );
  }
  if (others.length > 0) {
    return yield* refused(
      `${entry.displayName} has more than one ${container.label} named ${JSON.stringify(container.name)}`
    );
  }
  return {
    _tag: "Container",
    argument: container.argument,
    label: container.label,
    id: storedIdOf(only.id),
    name: only.name,
  } satisfies GrantBound;
});

export interface BoundRequest {
  readonly eventId: string;
  readonly grantable: GrantableTool;
}

export const boundOfChecked = (
  services: GrantRequestServices,
  { eventId, grantable: { entry, declared } }: BoundRequest,
  checked: CheckedBound
): Effect.Effect<GrantBound, ToolFailed> => {
  if (checked._tag === "Bound") {
    return Effect.succeed(checked.bound);
  }
  const declaration = declared[checked.container.argument];
  const container = declaration?.kind === "container" ? declaration : undefined;
  const lookup = container?.lookup;
  return container === undefined || lookup === undefined
    ? Effect.fail(
        refused(
          `Code cannot find a ${checked.container.label} of ${entry.displayName} by name`
        )
      )
    : lookedUpContainer(services, {
        eventId,
        entry,
        lookup,
        container: checked.container,
        storedIdOf:
          container.idFields === undefined && container.readParent !== true
            ? (id) => id
            : mcpContainerIdOf,
      });
};

export const requestedGrantOf = Effect.fnUntraced(function* requestedGrantOf(
  services: GrantRequestServices,
  {
    eventId,
    ownerWords,
  }: { readonly eventId: string; readonly ownerWords: string },
  request: GrantRequest
) {
  const grantable = grantableToolOf(services, request);
  if (Result.isFailure(grantable)) {
    return yield* refused(grantable.failure);
  }
  const checked = checkedBoundsOf(
    grantable.success.declared,
    request.bounds,
    ownerWords
  );
  if (Result.isFailure(checked)) {
    return yield* refused(checked.failure);
  }
  const bounds = yield* Effect.forEach(checked.success, (item) =>
    boundOfChecked(services, { eventId, grantable: grantable.success }, item)
  );
  const [first, ...rest] = bounds;
  if (first === undefined) {
    return yield* refused(`${request.tool} has no Grant bounds`);
  }
  const grantBounds: GrantBounds = [first, ...rest];
  const { entry } = grantable.success;
  return {
    catalogId: entry.catalogId,
    tool: request.tool,
    service: entry.displayName,
    offer: {
      kind: grantKindOf(entry.catalogId, request.tool),
      bounds: grantBounds,
      words: grantBoundsWords(grantBounds),
    },
  } satisfies RequestedGrant;
});
