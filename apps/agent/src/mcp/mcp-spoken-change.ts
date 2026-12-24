import { Predicate } from "effect";

import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import type { SpokenChange } from "../receipt/spoken-change.ts";
import { targetTitle } from "../receipt/target-label.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import { mcpEntryOf } from "./mcp-catalog.ts";
import { mcpQueuedEffectOf } from "./mcp-queued-effect.ts";
import { mcpTargetTextOf } from "./mcp-target-label.ts";
import { mcpEarlierStateOfCall } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

const nameKeyPattern = /^(?:summary|title|name|subject)$/iu;

export const mcpNamesIn = (value: unknown): readonly string[] => {
  if (Array.isArray(value)) {
    return value.flatMap(mcpNamesIn);
  }
  if (!Predicate.isObject(value)) {
    return [];
  }
  return Object.entries(value).flatMap(([key, member]) =>
    nameKeyPattern.test(key) && Predicate.isString(member)
      ? [member].filter((name) => name.trim() !== "")
      : mcpNamesIn(member)
  );
};

const deletingToolPattern = /(?:^|[^a-z])(?:delete|remove|trash)(?:[^a-z]|$)/iu;

const sendingToolPattern = /(?:^|[^a-z])(?:send|reply|forward)(?:[^a-z]|$)/iu;

const verbOfTool = (tool: string): SpokenChange["verb"] => {
  if (deletingToolPattern.test(tool)) {
    return "delete";
  }
  return sendingToolPattern.test(tool) ? "send" : "change";
};

interface NamedServiceCall {
  readonly displayName: string;
  readonly names: readonly string[];
  readonly sender?: string | undefined;
}

const recordTextOf = ({ names, sender }: NamedServiceCall) => {
  if (names.length > 0) {
    return names.map(targetTitle).join(", ");
  }
  return sender === undefined
    ? "something"
    : `something from ${targetTitle(sender)}`;
};

const namesToFind = ({ names, sender }: NamedServiceCall) =>
  (names.length === 0 && sender !== undefined ? [sender] : names).map(
    spokenNameOf
  );

const spokenAddition = (call: NamedServiceCall) =>
  spokenChange(
    "add",
    `${recordTextOf(call)} to ${call.displayName}`,
    namesToFind(call)
  );

const spokenEdit = (verb: SpokenChange["verb"], call: NamedServiceCall) =>
  spokenChange(
    verb,
    `${recordTextOf(call)} in ${call.displayName}`,
    namesToFind(call)
  );

export const mcpSpokenChangeOf = (
  services: Pick<McpToolServices, "catalog"> &
    Partial<Pick<McpToolServices, "earlierStates">>,
  call: McpCallInput
): SpokenChange => {
  const entry = mcpEntryOf(services.catalog, call.connection);
  const earlier = mcpEarlierStateOfCall(services, call);
  const named = {
    displayName: entry?.displayName ?? call.connection,
    names: [
      ...new Set([
        ...mcpNamesIn(earlier?.values),
        ...mcpNamesIn(call.arguments),
      ]),
    ],
    sender: earlier?.sender,
  };
  const effect = mcpQueuedEffectOf(services.catalog, {
    catalogId: call.connection,
    tool: call.tool,
  });
  if (effect === "add") {
    return spokenAddition(named);
  }
  return spokenEdit(verbOfTool(call.tool), named);
};

const mcpNotRunChangeOf = (
  services: Parameters<typeof mcpSpokenChangeOf>[0],
  call: McpCallInput,
  displayName: string
): SpokenChange => {
  const earlier = mcpEarlierStateOfCall(services, call);
  const names = [...new Set(mcpNamesIn(earlier?.values))];
  const sender = earlier?.sender;
  return names.length === 0 && sender === undefined
    ? spokenChange("make", `the change in ${displayName}`)
    : spokenEdit(verbOfTool(call.tool), { displayName, names, sender });
};

export const mcpCallLabelOf = (
  services: Parameters<typeof mcpSpokenChangeOf>[0],
  call: McpCallInput
): TargetLabel => {
  const entry = mcpEntryOf(services.catalog, call.connection);
  const target = mcpTargetTextOf(services.catalog, call.connection);
  if (entry === undefined || target === undefined) {
    return {};
  }
  return {
    ran: target,
    notRun: target,
    spoken: {
      ran: mcpSpokenChangeOf(services, call),
      notRun: mcpNotRunChangeOf(services, call, entry.displayName),
    },
  };
};
