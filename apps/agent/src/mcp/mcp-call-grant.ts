import { DateTime, Effect, Option, Predicate } from "effect";

import { grantBoundsWords } from "../approval/grant-bound-words.ts";
import {
  boundArgumentsOf,
  boundsHoldEachDeclared,
  isInsideBounds,
  offeredBoundsOf,
} from "../approval/grant-bound.ts";
import type {
  BoundContext,
  ContainerIdOf,
  GrantBounds,
} from "../approval/grant-bound.ts";
import { grantKindOf } from "../approval/grant.ts";
import type { CallGrant } from "../approval/grant.ts";
import { mcpMarkedCallClassOf } from "./mcp-always-ask.ts";
import { boundedMcpArgumentsOf } from "./mcp-bounded-arguments.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry, McpCatalogTool } from "./mcp-catalog.ts";
import { mcpContainerIdOf } from "./mcp-earlier-read.ts";
import type { McpEarlierState } from "./mcp-earlier-read.ts";
import type { McpGrantBounds } from "./mcp-grant-bounds.ts";
import type { FingerprintedMcpToolCopy } from "./mcp-tool-fingerprint.ts";
import {
  mcpCallClass,
  mcpEarlierStateOfCall,
  pinnedMcpCopyOf,
} from "./mcp-tool-services.ts";
import type {
  CallServices,
  McpCallInput,
  McpToolServices,
} from "./mcp-tool-services.ts";

type GrantServices = CallServices &
  Pick<McpToolServices, "ownerTimeZone" | "readIds" | "containerReads">;

const grantableClasses: ReadonlySet<string> = new Set(["Undoable", "Lasting"]);

const neverGrantedMarks = ["deletion", "payment", "permissionChange"] as const;

export const neverGranted = (
  tool: McpCatalogTool,
  args: Readonly<Record<string, unknown>>
) =>
  neverGrantedMarks.some((mark) => {
    const scope = tool[mark];
    return (
      scope !== undefined &&
      mcpMarkedCallClassOf({ [mark]: scope }, args) !== undefined
    );
  });

type Arguments = Readonly<Record<string, unknown>>;

const hasContainerBound = (declared: McpGrantBounds) =>
  Object.values(declared).some(({ kind }) => kind === "container");

interface GrantedCall {
  readonly entry: McpCatalogEntry;
  readonly copy: FingerprintedMcpToolCopy;
  readonly declared: McpGrantBounds;
  readonly args: Arguments;
  readonly containerIdOf: ContainerIdOf;
}

const containersOf = ({ declared, args, containerIdOf }: GrantedCall) =>
  Object.entries(declared).flatMap(([argument, bound]) => {
    const container =
      bound.kind === "container"
        ? containerIdOf(argument, args[argument])
        : undefined;
    return Predicate.isString(container) ? [container] : [];
  });

const isCheckedIdOf = (services: GrantServices, call: GrantedCall) => {
  const connection = call.entry.catalogId;
  if (!hasContainerBound(call.declared)) {
    return (id: string) => services.readIds.get(connection)?.has(id) === true;
  }
  const containers = containersOf(call);
  return (id: string) =>
    containers.some((container) =>
      services.containerReads.isReadFrom(connection, container, id)
    );
};

const boundedValueArgumentsOf = (
  services: GrantServices,
  call: GrantedCall
): ReadonlySet<string> => {
  const { kept } = boundedMcpArgumentsOf({
    entry: call.entry,
    copy: call.copy,
    args: call.args,
    isReadId: isCheckedIdOf(services, call),
  });
  return new Set(Object.keys(kept).map((name) => `arguments.${name}`));
};

const idsNotReadFromContainerOf = (
  services: GrantServices,
  call: GrantedCall
): ReadonlySet<string> => {
  const isCheckedId = isCheckedIdOf(services, call);
  return new Set(
    Object.entries(call.declared).flatMap(([argument, bound]) => {
      const id = call.args[argument];
      return bound.kind === "container" &&
        bound.readParent === true &&
        !(Predicate.isString(id) && isCheckedId(id))
        ? [`arguments.${argument}`]
        : [];
    })
  );
};

const idOfIdFields = (
  idFields: readonly string[],
  value: Readonly<Record<string, unknown>>
) => {
  const named = Object.keys(value).filter((key) => idFields.includes(key));
  const [field, ...others] = named;
  const id = field === undefined ? undefined : value[field];
  const onlyItsType = Object.entries(value).every(
    ([key, given]) => key === field || (key === "type" && given === field)
  );
  return others.length === 0 && onlyItsType && Predicate.isString(id)
    ? mcpContainerIdOf(id)
    : undefined;
};

const containerIdOfCall =
  (
    declared: McpGrantBounds,
    earlier: McpEarlierState | undefined
  ): ContainerIdOf =>
  (argument, value) => {
    const bound = declared[argument];
    if (bound?.kind !== "container") {
      return;
    }
    if (bound.readParent === true) {
      return earlier?.parent;
    }
    if (value === undefined) {
      return null;
    }
    if (bound.idFields === undefined) {
      return Predicate.isString(value) ? value : undefined;
    }
    if (Predicate.isString(value)) {
      return mcpContainerIdOf(value);
    }
    return Predicate.isObject(value)
      ? idOfIdFields(bound.idFields, value as Readonly<Record<string, unknown>>)
      : undefined;
  };

export const mcpCallGrantOf = (
  services: GrantServices,
  input: McpCallInput
): CallGrant | undefined => {
  const entry = mcpEntryOf(services.catalog, input.connection);
  const listed =
    entry === undefined ? undefined : mcpCatalogToolOf(entry, input.tool);
  const args = input.arguments ?? {};
  const copy =
    entry === undefined
      ? undefined
      : pinnedMcpCopyOf(services, entry, input.tool);
  if (
    entry === undefined ||
    listed?.grantBounds === undefined ||
    listed.outcome === undefined ||
    copy === undefined ||
    !grantableClasses.has(mcpCallClass(services, input)) ||
    neverGranted(listed, args)
  ) {
    return;
  }
  const declared = listed.grantBounds;
  const kind = grantKindOf(entry.catalogId, input.tool);
  const containerIdOf = containerIdOfCall(
    declared,
    mcpEarlierStateOfCall(services, input)
  );
  const granted = { entry, copy, declared, args, containerIdOf };
  const context = Effect.gen(
    function* boundContext(): Effect.fn.Return<BoundContext> {
      return {
        zone: yield* services.ownerTimeZone,
        now: yield* DateTime.now,
        containerIdOf,
      };
    }
  );
  return {
    kind,
    boundArguments: new Set(
      [...boundArgumentsOf(declared)].map((name) => `arguments.${name}`)
    ),
    boundedValueArguments: boundedValueArgumentsOf(services, granted),
    idsNotReadFromContainer: idsNotReadFromContainerOf(services, granted),
    isCoveredBy: (bounds: GrantBounds) =>
      context.pipe(
        Effect.map(
          (known) =>
            boundsHoldEachDeclared(declared, bounds) &&
            isInsideBounds(bounds, args, known)
        )
      ),
    offer: context.pipe(
      Effect.map((known) =>
        offeredBoundsOf(declared, args, known).pipe(
          Option.map((bounds) => ({
            kind,
            bounds,
            words: grantBoundsWords(bounds),
          }))
        )
      )
    ),
  };
};
