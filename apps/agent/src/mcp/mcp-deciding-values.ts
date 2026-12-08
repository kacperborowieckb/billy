import { Predicate } from "effect";

import type {
  DecidingArgument,
  DecidingArguments,
} from "../approval/deciding-values.ts";
import { namesAnAddress } from "../approval/value-source.ts";
import type { CallMcpToolInput } from "./call-mcp-tool-input.ts";
import { boundedMcpArgumentsOf } from "./mcp-bounded-arguments.ts";
import type { ChosenMcpCall } from "./mcp-call-connection.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import { mcpCopyOf } from "./mcp-tool-services.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

type McpServices = Pick<McpToolServices, "catalog" | "copies" | "readIds">;

type McpCall = ChosenMcpCall<typeof CallMcpToolInput.Type>;

const idArgumentName = /(?:^id|Id|_id)s?$/u;

const targetNamesOf = (
  { catalog }: McpServices,
  { connection, tool }: McpCall
): ReadonlySet<string> => {
  const entry = mcpEntryOf(catalog, connection);
  const declared =
    entry === undefined ? undefined : mcpCatalogToolOf(entry, tool);
  return new Set<string>([
    ...(declared?.idArguments ?? []),
    ...(declared?.approvalRead?._tag === "Name"
      ? [declared.approvalRead.targetArgument]
      : []),
  ]);
};

const boundedNamesOf = (
  { catalog, copies, readIds }: McpServices,
  { connection, tool, arguments: args = {} }: McpCall
): ReadonlySet<string> => {
  const entry = mcpEntryOf(catalog, connection);
  const copy = mcpCopyOf(copies, connection, tool);
  if (entry === undefined || copy === undefined) {
    return new Set();
  }
  const { kept } = boundedMcpArgumentsOf({
    entry,
    copy,
    args,
    isReadId: (id) => readIds.get(connection)?.has(id) === true,
  });
  return new Set(Object.keys(kept));
};

const holdsAddress = (value: unknown): boolean => {
  if (Predicate.isString(value)) {
    return namesAnAddress(value);
  }
  return Predicate.isObject(value) || Array.isArray(value)
    ? Object.values(value).some(holdsAddress)
    : false;
};

export const mcpDecidingValues = (
  services: McpServices,
  call: McpCall
): DecidingArguments => {
  const targets = targetNamesOf(services, call);
  const bounded = boundedNamesOf(services, call);
  return Object.entries(call.arguments ?? {}).map(
    ([name, value]): DecidingArgument => {
      const argument = `arguments.${name}`;
      const unlabelled = { labels: [], otherRecordLabels: [] };
      if (targets.has(name) || idArgumentName.test(name)) {
        return { argument, deciding: { _tag: "Target", ...unlabelled } };
      }
      if (bounded.has(name)) {
        return {
          argument,
          deciding: { _tag: "Argument", schema: { const: value }, value },
        };
      }
      return holdsAddress(value)
        ? { argument, deciding: { _tag: "Recipient", ...unlabelled } }
        : { argument, deciding: { _tag: "Argument", schema: {}, value } };
    }
  );
};
