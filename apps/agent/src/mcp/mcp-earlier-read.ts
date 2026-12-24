import { Option, Predicate, Schema } from "effect";

import type { McpEarlierList } from "./mcp-list-change.ts";

const fieldNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/u;
const tagNamePattern = /^[a-z][a-z0-9-]{0,31}$/u;
const idPattern =
  "(?<id>[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})";
const wholeId = new RegExp(`^(?:[a-z][a-z0-9+.-]*://)?${idPattern}$`, "iu");
const idAtPathEnd = new RegExp(
  `^[a-z][a-z0-9+.-]*://(?:[^/?#]*/)*(?:[^/?#]*-)?${idPattern}$`,
  "iu"
);

const McpFieldNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(fieldNamePattern))
);

const McpTagNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(tagNamePattern))
);

const McpTaggedValuesSchema = Schema.Struct({
  field: McpFieldNameSchema,
  tag: McpTagNameSchema,
});

const McpListValuesSchema = Schema.Struct({
  objects: Schema.optionalKey(McpFieldNameSchema),
  id: McpFieldNameSchema,
  items: McpFieldNameSchema,
  sender: Schema.optionalKey(McpFieldNameSchema),
});

export const McpEarlierReadSchema = Schema.Struct({
  tool: Schema.String,
  arguments: Schema.Record(McpFieldNameSchema, McpFieldNameSchema).pipe(
    Schema.check(Schema.isMinProperties(1))
  ),
  fixedArguments: Schema.optionalKey(
    Schema.Record(McpFieldNameSchema, Schema.Json)
  ),
  values: Schema.Union([McpTaggedValuesSchema, McpListValuesSchema]),
  parent: Schema.optionalKey(
    Schema.Struct({
      field: McpFieldNameSchema,
      tag: McpTagNameSchema,
      attribute: McpFieldNameSchema,
    })
  ),
});

export type McpEarlierRead = typeof McpEarlierReadSchema.Type;

export interface McpEarlierState {
  readonly values: Readonly<Record<string, Schema.Json>>;
  readonly parent: string | undefined;
  readonly lists?: readonly McpEarlierList[] | undefined;
  readonly sender?: string | undefined;
}

const decodeEnvelope = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))
);

const decodeValues = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json))
);

interface TaggedBlock {
  readonly start: number;
  readonly end: number;
  readonly inner: string;
}

const firstBlockOf = (text: string, tag: string): TaggedBlock | undefined => {
  const open = `<${tag}>`;
  const start = text.indexOf(open);
  if (start === -1) {
    return;
  }
  const close = text.indexOf(`</${tag}>`, start + open.length);
  return close === -1
    ? undefined
    : { start, end: close, inner: text.slice(start + open.length, close) };
};

const attributeIn = (block: string, attribute: string) => {
  const marker = `${attribute}="`;
  const start = block.indexOf(marker);
  if (start === -1) {
    return;
  }
  const end = block.indexOf('"', start + marker.length);
  return end === -1 ? undefined : block.slice(start + marker.length, end);
};

const canonicalIdOf = (id: string) => id.replaceAll("-", "").toLowerCase();

export const mcpContainerIdOf = (value: string) => {
  const id = wholeId.exec(value)?.groups?.["id"];
  return id === undefined ? value : canonicalIdOf(id);
};

const readParentIdOf = (value: string) => {
  const id = idAtPathEnd.exec(value)?.groups?.["id"];
  return id === undefined ? mcpContainerIdOf(value) : canonicalIdOf(id);
};

const fieldTextOf = (
  envelope: Readonly<Record<string, unknown>>,
  field: string
) => {
  const text = envelope[field];
  return Predicate.isString(text) ? text : undefined;
};

const parentBefore = (
  read: McpEarlierRead,
  envelope: Readonly<Record<string, unknown>>,
  valuesStart: number
): Option.Option<string | undefined> => {
  const { parent } = read;
  if (parent === undefined) {
    return Option.some(undefined);
  }
  const text = fieldTextOf(envelope, parent.field);
  const block = text === undefined ? undefined : firstBlockOf(text, parent.tag);
  const found =
    block === undefined || block.end > valuesStart
      ? undefined
      : attributeIn(block.inner, parent.attribute);
  return found === undefined
    ? Option.none()
    : Option.some(readParentIdOf(found));
};

const decodeObjects = Schema.decodeUnknownOption(
  Schema.NonEmptyArray(Schema.Record(Schema.String, Schema.Unknown))
);

const decodeListId = Schema.decodeUnknownOption(Schema.NonEmptyString);

const decodeListItems = Schema.decodeUnknownOption(Schema.Array(Schema.String));

const listStateOf = (
  { objects, id, items, sender }: typeof McpListValuesSchema.Type,
  envelope: Readonly<Record<string, unknown>>
): Option.Option<McpEarlierState> =>
  decodeObjects(objects === undefined ? [envelope] : envelope[objects]).pipe(
    Option.flatMap((found) =>
      Option.map(
        Option.all(
          found.map((object) =>
            Option.all({
              id: decodeListId(object[id]),
              items: decodeListItems(object[items] ?? []),
            })
          )
        ),
        (lists) => ({
          values: {},
          parent: undefined,
          lists,
          sender:
            sender === undefined ? undefined : fieldTextOf(found[0], sender),
        })
      )
    )
  );

const taggedStateOf = (
  read: McpEarlierRead,
  { field, tag }: typeof McpTaggedValuesSchema.Type,
  envelope: Readonly<Record<string, unknown>>
): Option.Option<McpEarlierState> =>
  Option.gen(function* taggedState() {
    const text = yield* Option.fromNullishOr(fieldTextOf(envelope, field));
    const block = yield* Option.fromNullishOr(firstBlockOf(text, tag));
    const values = yield* decodeValues(block.inner.trim());
    const parent = yield* parentBefore(
      read,
      envelope,
      read.parent?.field === field ? block.start : Number.POSITIVE_INFINITY
    );
    return { values, parent };
  });

export const mcpEarlierStateOf = (
  read: McpEarlierRead,
  resultText: string
): Option.Option<McpEarlierState> =>
  decodeEnvelope(resultText).pipe(
    Option.flatMap((envelope) =>
      "tag" in read.values
        ? taggedStateOf(read, read.values, envelope)
        : listStateOf(read.values, envelope)
    )
  );

export const mcpEarlierReadArgumentsOf = (
  read: McpEarlierRead,
  args: Readonly<Record<string, unknown>>
): Readonly<Record<string, unknown>> | undefined => {
  const readArguments: Record<string, unknown> = { ...read.fixedArguments };
  for (const [readArgument, callArgument] of Object.entries(read.arguments)) {
    const value = args[callArgument];
    if (value === undefined) {
      return;
    }
    readArguments[readArgument] = value;
  }
  return readArguments;
};

export const mcpEarlierStateKeyOf = ({
  connection,
  tool,
  arguments: args,
}: {
  readonly connection: string;
  readonly tool: string;
  readonly arguments?: Readonly<Record<string, unknown>> | undefined;
}) => JSON.stringify([connection, tool, args ?? {}]);
