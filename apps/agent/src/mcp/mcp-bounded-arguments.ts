import { Predicate } from "effect";

import { isBoundedByDeclaration, refersOrCombines } from "../bounded-value.ts";
import { isPinnedMcpTool, mcpCatalogToolOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import type { FingerprintedMcpToolCopy } from "./mcp-tool-fingerprint.ts";

const declarationOf = (
  inputSchema: FingerprintedMcpToolCopy["inputSchema"],
  argument: string
) => {
  const { properties } = inputSchema;
  if (!Predicate.isObject(properties) || !Object.hasOwn(properties, argument)) {
    return;
  }
  const declared = (properties as Record<string, unknown>)[argument];
  return Predicate.isObject(declared)
    ? (declared as Readonly<Record<string, unknown>>)
    : undefined;
};

export interface BoundedMcpCall {
  readonly entry: McpCatalogEntry;
  readonly copy: FingerprintedMcpToolCopy;
  readonly args: Readonly<Record<string, unknown>>;
  readonly isReadId: (id: string) => boolean;
}

const isBoundedArgument = (
  { entry, copy, isReadId }: BoundedMcpCall,
  argument: string,
  value: unknown
) => {
  const idArguments: readonly string[] =
    mcpCatalogToolOf(entry, copy.name)?.idArguments ?? [];
  const declared = declarationOf(copy.inputSchema, argument);
  if (declared === undefined || refersOrCombines(declared)) {
    return false;
  }
  return (
    isBoundedByDeclaration(declared, value) ||
    (idArguments.includes(argument) &&
      declared["type"] === "string" &&
      Predicate.isString(value) &&
      isReadId(value))
  );
};

export const boundedMcpArgumentsOf = (call: BoundedMcpCall) => {
  const bounded = isPinnedMcpTool(call.entry, call.copy)
    ? Object.entries(call.args).filter(([argument, value]) =>
        isBoundedArgument(call, argument, value)
      )
    : [];
  return {
    kept: Object.fromEntries(bounded),
    complete: bounded.length === Object.keys(call.args).length,
  };
};

export const hasOnlyBoundedMcpArguments = (call: BoundedMcpCall) =>
  isPinnedMcpTool(call.entry, call.copy) &&
  boundedMcpArgumentsOf(call).complete;
