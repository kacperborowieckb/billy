import { Predicate, Schema } from "effect";
import type { SchemaAST } from "effect";

import { journalFieldAnnotation } from "../journal/journal-field.ts";
import { JournalRecordSchema } from "../journal/journal-record.ts";

export const forgottenText = "Forgotten";

export const forgottenId = "forgotten";

export const stubbedProposal = JSON.stringify({
  choices: [{ name: forgottenText, actions: [] }],
});

export const stubbedServerAnswer = JSON.stringify({ action: "decline" });

export const stubbedFrozenInput = "{}";

export const stubbedServerQuestion = JSON.stringify({
  catalogId: forgottenId,
  tool: forgottenId,
  serviceName: forgottenText,
  form: {
    inputKey: forgottenId,
    message: forgottenText,
    field: forgottenId,
    choices: [{ value: forgottenId, label: forgottenText }],
  },
  sentArguments: {},
  round: 0,
});

const markOf = (ast: SchemaAST.AST) =>
  ast.annotations?.[journalFieldAnnotation];

const contentRedacted = (ast: SchemaAST.AST, value: unknown): unknown => {
  switch (ast._tag) {
    case "String": {
      return markOf(ast) === "content" && typeof value === "string"
        ? forgottenText
        : value;
    }
    case "Objects": {
      if (!Predicate.isObject(value)) {
        return value;
      }
      const redacted = { ...value };
      for (const property of ast.propertySignatures) {
        const name = String(property.name);
        if (name in redacted) {
          redacted[name] = contentRedacted(property.type, redacted[name]);
        }
      }
      return redacted;
    }
    case "Arrays": {
      if (!Array.isArray(value)) {
        return value;
      }
      return value.map((item: unknown, index) => {
        const element = ast.elements[index] ?? ast.rest[0];
        return element === undefined ? item : contentRedacted(element, item);
      });
    }
    case "Union": {
      let current = value;
      for (const member of ast.types) {
        current = contentRedacted(member, current);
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

const scrubbedOf = (text: string, ids: readonly string[]) => {
  let scrubbed = text;
  for (const id of ids) {
    scrubbed = scrubbed.replaceAll(id, forgottenId);
  }
  return scrubbed;
};

export const stubbedJournalRecord = (
  record: string,
  forgottenIds: readonly string[]
) => {
  const parsed: unknown = Schema.decodeUnknownSync(
    Schema.fromJsonString(Schema.Unknown)
  )(record);
  const member = Predicate.isObject(parsed)
    ? recordMemberOf(parsed._tag)
    : undefined;
  const redacted =
    member === undefined ? parsed : contentRedacted(member, parsed);
  return scrubbedOf(JSON.stringify(redacted), forgottenIds);
};
