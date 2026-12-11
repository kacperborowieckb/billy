import { Option, Predicate, Schema } from "effect";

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

export const McpEarlierReadSchema = Schema.Struct({
  tool: Schema.String,
  arguments: Schema.Record(McpFieldNameSchema, McpFieldNameSchema).pipe(
    Schema.check(Schema.isMinProperties(1))
  ),
  values: Schema.Struct({ field: McpFieldNameSchema, tag: McpTagNameSchema }),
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

export const mcpEarlierStateOf = (
  read: McpEarlierRead,
  resultText: string
): Option.Option<McpEarlierState> =>
  Option.gen(function* earlierState() {
    const envelope = yield* decodeEnvelope(resultText);
    const text = yield* Option.fromNullishOr(
      fieldTextOf(envelope, read.values.field)
    );
    const block = yield* Option.fromNullishOr(
      firstBlockOf(text, read.values.tag)
    );
    const values = yield* decodeValues(block.inner.trim());
    const parent = yield* parentBefore(
      read,
      envelope,
      read.parent?.field === read.values.field
        ? block.start
        : Number.POSITIVE_INFINITY
    );
    return { values, parent };
  });

export const mcpEarlierReadArgumentsOf = (
  read: McpEarlierRead,
  args: Readonly<Record<string, unknown>>
): Readonly<Record<string, unknown>> | undefined => {
  const readArguments: Record<string, unknown> = {};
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
