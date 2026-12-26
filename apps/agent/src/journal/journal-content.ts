import { Predicate } from "effect";

import { withChangedText } from "../schema-text.ts";
import { journalFieldAnnotation } from "./journal-field.ts";
import { JournalRecordSchema } from "./journal-record.ts";

export type ContentChange = (text: string) => string | undefined;

const noContent = (): string | undefined => undefined;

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

export const journalRecordWithChangedContent = (
  record: unknown,
  change: ContentChange
): unknown => {
  const member = Predicate.isObject(record)
    ? recordMemberOf(record._tag)
    : undefined;
  return member === undefined
    ? record
    : withChangedText(member, record, (text, ast) =>
        ast?.annotations?.[journalFieldAnnotation] === "content"
          ? change(text)
          : text
      );
};

export const journalRecordFieldsWithoutContent = (
  record: unknown
): Readonly<Record<string, unknown>> => {
  const withoutContent = journalRecordWithChangedContent(record, noContent);
  if (!Predicate.isObject(withoutContent)) {
    return {};
  }
  const { _tag: _kind, ...fields } = withoutContent;
  return fields;
};
