import { Schema } from "effect";

const maxHexIdLength = 64;
const minHexIdLength = 16;

export const McpIdShapeSchema = Schema.TaggedUnion({
  Uuid: {},
  Hex: {
    length: Schema.Int.pipe(
      Schema.check(
        Schema.isBetween({ minimum: minHexIdLength, maximum: maxHexIdLength })
      )
    ),
  },
  Number: {},
});

export type McpIdShape = typeof McpIdShapeSchema.Type;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export const matchesMcpIdShape = (shape: McpIdShape, value: unknown) => {
  switch (shape._tag) {
    case "Uuid": {
      return typeof value === "string" && uuidPattern.test(value);
    }
    case "Hex": {
      return (
        typeof value === "string" &&
        value.length === shape.length &&
        /^[0-9a-f]+$/u.test(value)
      );
    }
    case "Number": {
      return typeof value === "number" && Number.isSafeInteger(value);
    }
    default: {
      return shape satisfies never;
    }
  }
};
