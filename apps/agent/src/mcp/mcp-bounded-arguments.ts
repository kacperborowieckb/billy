import { Predicate } from "effect";

import {
  isBoundedByDeclaration,
  isTimeOfFormat,
  refersOrCombines,
} from "../bounded-value.ts";
import { isPinnedMcpTool, mcpCatalogToolOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry, McpCatalogTool } from "./mcp-catalog.ts";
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

const markedTimeFormatOf = (
  tool: McpCatalogTool | undefined,
  argument: string
) => {
  const { timeArguments = {} } = tool ?? {};
  return Object.hasOwn(timeArguments, argument)
    ? timeArguments[argument]
    : undefined;
};

const isMarkedTime = (
  tool: McpCatalogTool | undefined,
  argument: string,
  value: unknown
) => {
  const format = markedTimeFormatOf(tool, argument);
  return format !== undefined && isTimeOfFormat(format, value);
};

const isBoundedArgument = (
  { entry, copy, isReadId }: BoundedMcpCall,
  argument: string,
  value: unknown
) => {
  const tool = mcpCatalogToolOf(entry, copy.name);
  const idArguments: readonly string[] = tool?.idArguments ?? [];
  const declared = declarationOf(copy.inputSchema, argument);
  if (declared === undefined || refersOrCombines(declared)) {
    return false;
  }
  if (isBoundedByDeclaration(declared, value)) {
    return true;
  }
  return (
    declared["type"] === "string" &&
    Predicate.isString(value) &&
    ((idArguments.includes(argument) && isReadId(value)) ||
      isMarkedTime(tool, argument, value))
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
