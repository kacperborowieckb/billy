import type { Schema } from "effect";

type Path = readonly string[];

const pathOf = (place: string): Path => place.trim().split(".");

const placeInList = /^\d+$/u;

const partAt = (
  data: Schema.Json,
  segment: string
): Schema.Json | undefined => {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  if (Array.isArray(data)) {
    return placeInList.test(segment) ? data[Number(segment)] : undefined;
  }
  return Object.hasOwn(data, segment)
    ? (data as Readonly<Record<string, Schema.Json>>)[segment]
    : undefined;
};

const isItem = (data: Schema.Json, [segment = "", ...rest]: Path): boolean => {
  const part = partAt(data, segment);
  if (part === undefined) {
    return false;
  }
  return rest.length === 0 ? Array.isArray(data) : isItem(part, rest);
};

const restBelow = (paths: readonly Path[], segment: string) =>
  paths.flatMap(([first, ...rest]) =>
    first === segment && rest.length > 0 ? [rest] : []
  );

const without = (data: Schema.Json, paths: readonly Path[]): Schema.Json => {
  if (paths.length === 0 || typeof data !== "object" || data === null) {
    return data;
  }
  if (Array.isArray(data)) {
    const leftOut = new Set(
      paths.flatMap(([segment, ...rest]) =>
        rest.length === 0 ? [Number(segment)] : []
      )
    );
    return data.flatMap((item, index) =>
      leftOut.has(index) ? [] : [without(item, restBelow(paths, String(index)))]
    );
  }
  return Object.fromEntries(
    Object.entries(data).map(([name, part]) => [
      name,
      without(part, restBelow(paths, name)),
    ])
  );
};

export const placesOfNoItem = (
  data: Schema.Json,
  places: readonly string[]
): readonly string[] => places.filter((place) => !isItem(data, pathOf(place)));

export const withoutItemsAt = (
  data: Schema.Json,
  places: readonly string[]
): Schema.Json => without(data, places.map(pathOf));
