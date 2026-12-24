import type { Schema } from "effect";

type Fields = ReadonlyMap<string, Shape>;

type Shape =
  | { readonly _tag: "Plain"; readonly name: string }
  | { readonly _tag: "List"; readonly item: Shape | undefined }
  | { readonly _tag: "Fields"; readonly fields: Fields };

const plain = (name: string): Shape => ({ _tag: "Plain", name });

const joinedFields = (left: Fields, right: Fields): Fields =>
  new Map([
    ...left,
    ...[...right].map(
      ([name, shape]) => [name, joinedShape(left.get(name), shape)] as const
    ),
  ]);

const joinedShape = (left: Shape | undefined, right: Shape): Shape => {
  if (left?._tag === "Fields" && right._tag === "Fields") {
    return { _tag: "Fields", fields: joinedFields(left.fields, right.fields) };
  }
  if (left?._tag === "List" && right._tag === "List") {
    return {
      _tag: "List",
      item:
        right.item === undefined
          ? left.item
          : joinedShape(left.item, right.item),
    };
  }
  return left === undefined || (left._tag === "Plain" && left.name === "null")
    ? right
    : left;
};

const shapeOf = (data: Schema.Json): Shape => {
  if (data === null) {
    return plain("null");
  }
  if (typeof data !== "object") {
    return plain(typeof data);
  }
  if (Array.isArray(data)) {
    let item: Shape | undefined;
    for (const part of data) {
      item = joinedShape(item, shapeOf(part));
    }
    return { _tag: "List", item };
  }
  return {
    _tag: "Fields",
    fields: new Map(
      Object.entries(data).map(([name, value]) => [name, shapeOf(value)])
    ),
  };
};

const textOf = (shape: Shape): string => {
  switch (shape._tag) {
    case "Plain": {
      return shape.name;
    }
    case "List": {
      return `[${shape.item === undefined ? "" : textOf(shape.item)}]`;
    }
    case "Fields": {
      return `{${[...shape.fields]
        .map(([name, value]) => `${JSON.stringify(name)}: ${textOf(value)}`)
        .join(", ")}}`;
    }
    default: {
      return shape satisfies never;
    }
  }
};

export const fieldsOf = (data: Schema.Json) => textOf(shapeOf(data));
