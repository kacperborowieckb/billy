import { Predicate } from "effect";
import type { SchemaAST } from "effect";

import { journalFieldAnnotation } from "./journal-field.ts";
import { JournalRecordSchema } from "./journal-record.ts";

export type ContentReplacement = string | undefined;

const markOf = (ast: SchemaAST.AST) =>
  ast.annotations?.[journalFieldAnnotation];

const withReplacedContent = (
  ast: SchemaAST.AST,
  value: unknown,
  replacement: ContentReplacement
): unknown => {
  switch (ast._tag) {
    case "String": {
      return markOf(ast) === "content" && typeof value === "string"
        ? replacement
        : value;
    }
    case "Objects": {
      if (!Predicate.isObject(value)) {
        return value;
      }
      const types = new Map(
        ast.propertySignatures.map(
          (property) => [String(property.name), property.type] as const
        )
      );
      return Object.fromEntries(
        Object.entries(value).flatMap(([name, field]) => {
          const type = types.get(name);
          const next =
            type === undefined
              ? field
              : withReplacedContent(type, field, replacement);
          return next === undefined ? [] : [[name, next]];
        })
      );
    }
    case "Arrays": {
      if (!Array.isArray(value)) {
        return value;
      }
      return value.map((item: unknown, index) => {
        const element = ast.elements[index] ?? ast.rest[0];
        return element === undefined
          ? item
          : withReplacedContent(element, item, replacement);
      });
    }
    case "Union": {
      let current = value;
      for (const member of ast.types) {
        current = withReplacedContent(member, current, replacement);
      }
      return current;
    }
    default: {
      return value;
    }
  }
};

const recordMemberOf = (tag: unknown) =>
  JournalRecordSchema.ast._tag === "Union"
    ? JournalRecordSchema.ast.types.find(
        (member) =>
          member._tag === "Objects" &&
          member.propertySignatures.some(
            (property) =>
              property.name === "_tag" &&
              property.type._tag === "Literal" &&
              property.type.literal === tag
          )
      )
    : undefined;

export const journalRecordWithReplacedContent = (
  record: unknown,
  replacement: ContentReplacement
): unknown => {
  const member = Predicate.isObject(record)
    ? recordMemberOf(record._tag)
    : undefined;
  return member === undefined
    ? record
    : withReplacedContent(member, record, replacement);
};

export const journalRecordFieldsWithoutContent = (
  record: unknown
): Readonly<Record<string, unknown>> => {
  const withoutContent = journalRecordWithReplacedContent(record, undefined);
  if (!Predicate.isObject(withoutContent)) {
    return {};
  }
  const { _tag: _kind, ...fields } = withoutContent;
  return fields;
};
