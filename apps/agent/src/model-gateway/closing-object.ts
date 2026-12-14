import { Option, Schema } from "effect";

const decodeJson = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Unknown)
);

const closingFence = /\s*```\s*$/u;

export const closingObjectOf = (answer: string) => {
  const text = answer.replace(closingFence, "").trim();
  if (!text.endsWith("}")) {
    return text;
  }
  for (
    let start = text.indexOf("{");
    start !== -1;
    start = text.indexOf("{", start + 1)
  ) {
    const candidate = text.slice(start);
    if (Option.isSome(decodeJson(candidate))) {
      return candidate;
    }
  }
  return text;
};
