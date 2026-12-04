import type { SchemaAST, Schema } from "effect";

import { journalFieldAnnotation, journalFieldKinds } from "./journal-field.ts";

const markOf = (ast: SchemaAST.AST) => {
  const mark = ast.annotations?.[journalFieldAnnotation];
  return journalFieldKinds.find((kind) => kind === mark);
};

const unmarkedPathsOf = (
  ast: SchemaAST.AST,
  path: string
): readonly string[] => {
  switch (ast._tag) {
    case "String": {
      return markOf(ast) === undefined ? [path] : [];
    }
    case "Objects": {
      return ast.propertySignatures.flatMap((property) =>
        unmarkedPathsOf(property.type, `${path}.${String(property.name)}`)
      );
    }
    case "Arrays": {
      return [...ast.elements, ...ast.rest].flatMap((element) =>
        unmarkedPathsOf(element, `${path}[]`)
      );
    }
    case "Union": {
      return ast.types.flatMap((member) => unmarkedPathsOf(member, path));
    }
    default: {
      return [];
    }
  }
};

const recordNameOf = (record: SchemaAST.AST) =>
  record._tag === "Objects"
    ? record.propertySignatures
        .map(({ name, type }) =>
          name === "_tag" && type._tag === "Literal" ? String(type.literal) : ""
        )
        .join("")
    : "";

export const unmarkedJournalFields = (schema: Schema.Top) =>
  schema.ast._tag === "Union"
    ? schema.ast.types.flatMap((record) =>
        unmarkedPathsOf(record, recordNameOf(record))
      )
    : unmarkedPathsOf(schema.ast, "record");
