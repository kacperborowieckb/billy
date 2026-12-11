import { Option, Predicate, Schema } from "effect";

const resultIdPattern = /^[A-Za-z0-9_@.:-]{1,256}$/u;

const ResultObjectSchema = Schema.Record(Schema.String, Schema.Unknown);

const decodeStructured = Schema.decodeUnknownOption(ResultObjectSchema);

const decodeText = Schema.decodeUnknownOption(
  Schema.fromJsonString(ResultObjectSchema)
);

export type McpResultId = string | number;

export interface McpResultContent {
  readonly text: string;
  readonly structured: unknown;
}

export const mcpResultObjectOf = ({
  text,
  structured,
}: McpResultContent): Option.Option<Readonly<Record<string, unknown>>> =>
  decodeStructured(structured).pipe(Option.orElse(() => decodeText(text)));

export const isMcpResultId = (value: unknown): value is McpResultId =>
  (Predicate.isString(value) && resultIdPattern.test(value)) ||
  (typeof value === "number" && Number.isSafeInteger(value));

const fieldOf = (value: unknown, field: string): unknown =>
  Predicate.isObject(value) && Object.hasOwn(value, field)
    ? (value as Readonly<Record<string, unknown>>)[field]
    : undefined;

export const mcpValueAt = (
  content: unknown,
  path: readonly string[]
): unknown => {
  let value = content;
  for (const field of path) {
    value = fieldOf(value, field);
    if (value === undefined) {
      return undefined;
    }
  }
  return value;
};

const valuesAt = (
  value: unknown,
  path: readonly string[]
): readonly unknown[] | undefined => {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return undefined;
    }
    const each = value.map((item) => valuesAt(item, path));
    return each.every((found) => found !== undefined)
      ? each.flatMap((found) => found ?? [])
      : undefined;
  }
  const [field, ...rest] = path;
  if (field === undefined) {
    return [value];
  }
  const inner = fieldOf(value, field);
  return inner === undefined ? undefined : valuesAt(inner, rest);
};

export const mcpResultIdsAt = (
  content: unknown,
  path: readonly string[]
): readonly McpResultId[] | undefined => {
  const found = valuesAt(content, path);
  return found !== undefined && found.every(isMcpResultId) ? found : undefined;
};
