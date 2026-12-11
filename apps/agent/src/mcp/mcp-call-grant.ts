import { DateTime, Effect, Option } from "effect";

import { grantBoundsWords } from "../approval/grant-bound-words.ts";
import {
  boundArgumentsOf,
  boundsHoldEachDeclared,
  isInsideBounds,
  offeredBoundsOf,
} from "../approval/grant-bound.ts";
import type { BoundContext, GrantBounds } from "../approval/grant-bound.ts";
import { grantKindOf } from "../approval/grant.ts";
import type { CallGrant } from "../approval/grant.ts";
import { mcpMarkedCallClassOf } from "./mcp-always-ask.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalogTool } from "./mcp-catalog.ts";
import { mcpCallClass, pinnedMcpCopyOf } from "./mcp-tool-services.ts";
import type {
  CallServices,
  McpCallInput,
  McpToolServices,
} from "./mcp-tool-services.ts";

type GrantServices = CallServices & Pick<McpToolServices, "ownerTimeZone">;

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

export const mcpCallGrantOf = (
  services: GrantServices,
  input: McpCallInput
): CallGrant | undefined => {
  const entry = mcpEntryOf(services.catalog, input.connection);
  const listed =
    entry === undefined ? undefined : mcpCatalogToolOf(entry, input.tool);
  const args = input.arguments ?? {};
  if (
    entry === undefined ||
    listed?.grantBounds === undefined ||
    listed.outcome === undefined ||
    pinnedMcpCopyOf(services, entry, input.tool) === undefined ||
    !grantableClasses.has(mcpCallClass(services, input)) ||
    neverGranted(listed, args)
  ) {
    return;
  }
  const declared = listed.grantBounds;
  const kind = grantKindOf(entry.catalogId, input.tool);
  const context = Effect.gen(
    function* boundContext(): Effect.fn.Return<BoundContext> {
      return { zone: yield* services.ownerTimeZone, now: yield* DateTime.now };
    }
  );
  return {
    kind,
    boundArguments: new Set(
      [...boundArgumentsOf(declared)].map((name) => `arguments.${name}`)
    ),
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
