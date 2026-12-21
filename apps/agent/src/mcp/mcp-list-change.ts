import { Option, Schema } from "effect";

const fieldNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/u;

const McpFieldNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(fieldNamePattern))
);

export const McpListChangeSchema = Schema.Struct({
  adds: Schema.optionalKey(McpFieldNameSchema),
  removes: Schema.optionalKey(McpFieldNameSchema),
  oneAtATimePrefix: Schema.optionalKey(
    Schema.String.pipe(Schema.check(Schema.isMinLength(1)))
  ),
});

export type McpListChange = typeof McpListChangeSchema.Type;

export interface McpEarlierList {
  readonly id: string;
  readonly items: readonly string[];
}

export interface McpListRestore {
  readonly id: string;
  readonly putBack: readonly string[];
  readonly takeAway: readonly string[];
}

const decodeItems = Schema.decodeUnknownOption(Schema.Array(Schema.String));

const itemsOf = (
  args: Readonly<Record<string, unknown>>,
  argument: string | undefined
): Option.Option<ReadonlySet<string>> =>
  argument === undefined || args[argument] === undefined
    ? Option.some(new Set())
    : decodeItems(args[argument]).pipe(Option.map((items) => new Set(items)));

interface AppliedListChange {
  readonly added: ReadonlySet<string>;
  readonly removed: ReadonlySet<string>;
  readonly prefix: string | undefined;
}

const restoreOf = (
  { id, items }: McpEarlierList,
  { added, removed, prefix }: AppliedListChange
): McpListRestore => {
  const isOneAtATime = (item: string) =>
    prefix !== undefined && item.startsWith(prefix);
  const displacesOthers = [...added].some(isOneAtATime);
  return {
    id,
    putBack: items.filter(
      (item) =>
        removed.has(item) ||
        (displacesOthers && isOneAtATime(item) && !added.has(item))
    ),
    takeAway: [...added].filter((item) => !items.includes(item)),
  };
};

export const mcpListRestoresOf = (
  { adds, removes, oneAtATimePrefix }: McpListChange,
  args: Readonly<Record<string, unknown>>,
  earlier: readonly McpEarlierList[] | undefined
): readonly McpListRestore[] | undefined => {
  const added = itemsOf(args, adds);
  const removed = itemsOf(args, removes);
  if (
    earlier === undefined ||
    Option.isNone(added) ||
    Option.isNone(removed) ||
    [...added.value].some((item) => removed.value.has(item))
  ) {
    return;
  }
  return earlier
    .map((list) =>
      restoreOf(list, {
        added: added.value,
        removed: removed.value,
        prefix: oneAtATimePrefix,
      })
    )
    .filter(
      ({ putBack, takeAway }) => putBack.length > 0 || takeAway.length > 0
    );
};
