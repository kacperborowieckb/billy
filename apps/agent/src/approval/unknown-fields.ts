import { Predicate } from "effect";

export const unknownFieldsOf = (
  requested: unknown,
  decoded: unknown,
  path = ""
): readonly string[] => {
  if (Array.isArray(requested) && Array.isArray(decoded)) {
    return requested.flatMap((item, index) =>
      unknownFieldsOf(item, decoded[index], `${path}[${index}]`)
    );
  }
  if (Predicate.isObject(requested) && Predicate.isObject(decoded)) {
    return Object.entries(requested).flatMap(([name, value]) => {
      const field = path === "" ? name : `${path}.${name}`;
      return Object.hasOwn(decoded, name)
        ? unknownFieldsOf(value, decoded[name], field)
        : [field];
    });
  }
  return [];
};
