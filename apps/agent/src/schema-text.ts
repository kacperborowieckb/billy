import { Predicate } from "effect";
import type { SchemaAST } from "effect";

export type TextChange = (
  text: string,
  ast: SchemaAST.AST | undefined
) => string | undefined;

type ObjectsAst = Extract<SchemaAST.AST, { readonly _tag: "Objects" }>;

const withoutMissing = (entries: readonly (readonly [string, unknown])[]) =>
  Object.fromEntries(entries.filter(([, value]) => value !== undefined));

export const withChangedPlainText = (
  value: unknown,
  change: TextChange
): unknown => {
  if (typeof value === "string") {
    return change(value, undefined);
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => withChangedPlainText(item, change));
  }
  return Predicate.isObject(value)
    ? withoutMissing(
        Object.entries(value).map(([key, item]) => [
          key,
          withChangedPlainText(item, change),
        ])
      )
    : value;
};

const fitsLiteralsOf = (ast: SchemaAST.AST, value: unknown) =>
  ast._tag !== "Objects" ||
  !Predicate.isObject(value) ||
  ast.propertySignatures.every(
    ({ name, type }) =>
      type._tag !== "Literal" ||
      value[String(name)] === undefined ||
      value[String(name)] === type.literal
  );

const fieldTypeOf = (ast: ObjectsAst, name: string) =>
  ast.propertySignatures.find((property) => String(property.name) === name)
    ?.type ?? ast.indexSignatures[0]?.type;

export const withChangedText = (
  ast: SchemaAST.AST,
  value: unknown,
  change: TextChange
): unknown => {
  switch (ast._tag) {
    case "String": {
      return typeof value === "string" ? change(value, ast) : value;
    }
    case "Objects": {
      return Predicate.isObject(value)
        ? withoutMissing(
            Object.entries(value).map(([name, field]) => {
              const type = fieldTypeOf(ast, name);
              return [
                name,
                type === undefined
                  ? field
                  : withChangedText(type, field, change),
              ];
            })
          )
        : value;
    }
    case "Arrays": {
      return Array.isArray(value)
        ? value.map((item: unknown, index) => {
            const element = ast.elements[index] ?? ast.rest[0];
            return element === undefined
              ? item
              : withChangedText(element, item, change);
          })
        : value;
    }
    case "Union": {
      let current = value;
      for (const member of ast.types) {
        if (fitsLiteralsOf(member, current)) {
          current = withChangedText(member, current, change);
        }
      }
      return current;
    }
    case "Suspend": {
      return withChangedText(ast.thunk(), value, change);
    }
    case "Unknown":
    case "Any":
    case "Declaration": {
      return withChangedPlainText(value, change);
    }
    default: {
      return value;
    }
  }
};
