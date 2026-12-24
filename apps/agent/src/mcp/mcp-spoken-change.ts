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

const namesIn = (value: unknown): readonly string[] => {
  if (Array.isArray(value)) {
    return value.flatMap(namesIn);
  }
  if (!Predicate.isObject(value)) {
    return [];
  }
  return Object.entries(value).flatMap(([key, member]) =>
    nameKeyPattern.test(key) && Predicate.isString(member)
      ? [member].filter((name) => name.trim() !== "")
      : namesIn(member)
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
}

const titlesOf = (names: readonly string[]) =>
  names.length === 0 ? "something" : names.map(targetTitle).join(", ");

const spokenAddition = ({ displayName, names }: NamedServiceCall) =>
  spokenChange(
    "add",
    `${titlesOf(names)} to ${displayName}`,
    names.map(spokenNameOf)
  );

const spokenEdit = (
  verb: SpokenChange["verb"],
  { displayName, names }: NamedServiceCall
) =>
  spokenChange(
    verb,
    `${titlesOf(names)} in ${displayName}`,
    names.map(spokenNameOf)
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
      ...new Set([...namesIn(earlier?.values), ...namesIn(call.arguments)]),
    ],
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
  const names = [
    ...new Set(namesIn(mcpEarlierStateOfCall(services, call)?.values)),
  ];
  return names.length === 0
    ? spokenChange("make", `the change in ${displayName}`)
    : spokenEdit(verbOfTool(call.tool), { displayName, names });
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
