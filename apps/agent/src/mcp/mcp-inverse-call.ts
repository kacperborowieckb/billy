import { Option, Predicate } from "effect";
import type { Schema } from "effect";

import type { McpEarlierState } from "./mcp-earlier-read.ts";
import type { McpInverse, McpInverseSource } from "./mcp-inverse.ts";
import { mcpListRestoresOf } from "./mcp-list-change.ts";
import type { McpListRestore } from "./mcp-list-change.ts";
import { mcpArgumentDeclarationOf } from "./mcp-pinned-definition.ts";
import type { PinnedInputSchema } from "./mcp-pinned-definition.ts";
import {
  isMcpResultId,
  mcpResultIdsAt,
  mcpResultObjectOf,
} from "./mcp-result-path.ts";
import type { McpResultContent } from "./mcp-result-path.ts";

const itemCountLimitsOf = (
  target: PinnedInputSchema | undefined,
  argument: string
) => {
  const declared =
    target === undefined
      ? undefined
      : mcpArgumentDeclarationOf(target, argument);
  const { minItems, maxItems } = declared ?? {};
  return {
    minimum: typeof minItems === "number" ? minItems : 0,
    maximum: typeof maxItems === "number" ? maxItems : Number.POSITIVE_INFINITY,
  };
};

const hasEachEarlierValue = (
  given: unknown,
  earlier: McpEarlierState | undefined
) =>
  Predicate.isObject(given) &&
  earlier !== undefined &&
  Object.keys(given).every((key) => Object.hasOwn(earlier.values, key));

export interface ReversibleCall {
  readonly args: Readonly<Record<string, unknown>>;
  readonly target: PinnedInputSchema | undefined;
  readonly earlier: McpEarlierState | undefined;
}

export const allowsEachMcpArgument = (
  { onlyArguments }: McpInverse,
  args: Readonly<Record<string, unknown>>
) =>
  onlyArguments === undefined ||
  Object.keys(args).every((argument) => onlyArguments.includes(argument));

export const isReversibleMcpCall = (
  inverse: McpInverse,
  { args, target, earlier }: ReversibleCall
) => {
  if (
    !allowsEachMcpArgument(inverse, args) ||
    (inverse.listChange !== undefined &&
      mcpListRestoresOf(inverse.listChange, args, earlier?.lists) === undefined)
  ) {
    return false;
  }
  return Object.entries(inverse.arguments).every(([argument, from]) => {
    switch (from._tag) {
      case "ResultIds": {
        const list = args[from.oneForEachOf];
        const { minimum, maximum } = itemCountLimitsOf(target, argument);
        return (
          Array.isArray(list) &&
          list.length >= minimum &&
          list.length <= maximum
        );
      }
      case "EarlierValues": {
        return hasEachEarlierValue(args[from.of], earlier);
      }
      default: {
        return true;
      }
    }
  });
};

export interface InvertedCall {
  readonly args: Readonly<Record<string, Schema.Json | undefined>>;
  readonly result: McpResultContent;
  readonly earlier?: McpEarlierState | undefined;
  readonly restore?: McpListRestore | undefined;
}

const earlierValuesOf = (
  given: unknown,
  earlier: McpEarlierState | undefined
): Schema.Json | undefined => {
  if (!hasEachEarlierValue(given, earlier) || earlier === undefined) {
    return;
  }
  return Object.fromEntries(
    Object.keys(given as object).map((key) => [
      key,
      earlier.values[key] ?? null,
    ])
  );
};

const missing = Symbol("missing");

const itemsUnlessEmpty = (items: readonly string[] | undefined) => {
  if (items === undefined) {
    return missing;
  }
  return items.length === 0 ? undefined : [...items];
};

const invertedArgumentOf = (
  from: McpInverseSource,
  { args, earlier, restore }: Omit<InvertedCall, "result">,
  content: Option.Option<Readonly<Record<string, unknown>>>
): Schema.Json | undefined | typeof missing => {
  switch (from._tag) {
    case "CallArgument": {
      return args[from.argument];
    }
    case "ResultField": {
      const id = Option.getOrUndefined(content)?.[from.field];
      return isMcpResultId(id) ? id : missing;
    }
    case "ResultIds": {
      const ids = Option.getOrUndefined(
        Option.map(content, (fields) => mcpResultIdsAt(fields, from.path))
      );
      const list = args[from.oneForEachOf];
      return ids !== undefined &&
        Array.isArray(list) &&
        ids.length === list.length
        ? [...ids]
        : missing;
    }
    case "EarlierValues": {
      return earlierValuesOf(args[from.of], earlier) ?? missing;
    }
    case "ListId": {
      return restore?.id ?? missing;
    }
    case "ItemsToPutBack": {
      return itemsUnlessEmpty(restore?.putBack);
    }
    case "ItemsToTakeAway": {
      return itemsUnlessEmpty(restore?.takeAway);
    }
    default: {
      return from satisfies never;
    }
  }
};

export const mcpInverseArgumentsOf = (
  { arguments: mapping }: McpInverse,
  call: InvertedCall
): Readonly<Record<string, Schema.Json>> | undefined => {
  const content = mcpResultObjectOf(call.result);
  const inverted: Record<string, Schema.Json> = {};
  for (const [argument, from] of Object.entries(mapping)) {
    const value = invertedArgumentOf(from, call, content);
    if (value === missing) {
      return;
    }
    if (value !== undefined) {
      inverted[argument] = value;
    }
  }
  return inverted;
};

export const mcpInverseCallsOf = (
  inverse: McpInverse,
  call: Omit<InvertedCall, "restore">
): readonly Readonly<Record<string, Schema.Json>>[] => {
  const restores =
    inverse.listChange === undefined
      ? [undefined]
      : (mcpListRestoresOf(
          inverse.listChange,
          call.args,
          call.earlier?.lists
        ) ?? []);
  return restores.flatMap((restore) => {
    const inverted = mcpInverseArgumentsOf(inverse, { ...call, restore });
    return inverted === undefined ? [] : [inverted];
  });
};
