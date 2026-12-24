import { Effect, Option, Predicate, Schema } from "effect";

import type { TakenPicture } from "../background-job/taken-pictures.ts";
import type { Files } from "../file/files.ts";
import { isResearch } from "./page-source.ts";
import type { FrozenSource } from "./page-source.ts";
import type { PageValue } from "./page-value.ts";

const base64Of = Schema.encodeSync(Schema.Uint8ArrayFromBase64);

const NumberedPictureSchema = Schema.Struct({ picture: Schema.Int });

const KeptPictureSchema = Schema.Struct({ pageFile: Schema.String });

const isKeptPicture = Schema.is(KeptPictureSchema);

const numberOfPicture = (data: Schema.Json) =>
  Predicate.isObject(data) &&
  Object.keys(data).length === 1 &&
  Schema.is(NumberedPictureSchema)(data)
    ? Option.some(data.picture)
    : Option.none<number>();

const mappedData = (
  data: Schema.Json,
  replaced: (part: Schema.Json) => Option.Option<Schema.Json>
): Schema.Json =>
  Option.getOrElse(replaced(data), () => {
    if (data === null || typeof data !== "object") {
      return data;
    }
    if (Array.isArray(data)) {
      return data.map((part) => mappedData(part, replaced));
    }
    return Object.fromEntries(
      Object.entries(data).map(([name, part]) => [
        name,
        mappedData(part, replaced),
      ])
    );
  });

const collected = <Found>(
  data: Schema.Json,
  found: (part: Schema.Json) => Option.Option<Found>
): readonly Found[] => {
  const all: Found[] = [];
  mappedData(data, (part) => {
    all.push(...Option.toArray(found(part)));
    return Option.none();
  });
  return all;
};

const keptFileIdOf = (part: Schema.Json) =>
  isKeptPicture(part) ? Option.some(part.pageFile) : Option.none<string>();

export const holdsKeptPicture = (data: Schema.Json) =>
  collected(data, keptFileIdOf).length > 0;

export const pictureNumbersIn = (data: Schema.Json) =>
  collected(data, numberOfPicture);

export const withKeptPictures = (
  data: Schema.Json,
  taken: readonly Pick<TakenPicture, "fileId" | "pictureNumber">[]
) =>
  mappedData(data, (part) =>
    Option.flatMap(numberOfPicture(part), (number) =>
      Option.fromUndefinedOr(
        taken.find(({ pictureNumber }) => pictureNumber === number)
      )
    ).pipe(Option.map(({ fileId }) => ({ pageFile: fileId })))
  );

const pictureTextOf = Effect.fnUntraced(function* pictureTextOf(
  files: Pick<Files["Service"], "byId" | "bytesOf">,
  fileId: string
) {
  const file = yield* files.byId(fileId);
  if (Option.isNone(file)) {
    return Option.none<string>();
  }
  const { mediaType, version } = file.value;
  return Option.map(
    yield* files.bytesOf(fileId, version),
    (bytes) => `data:${mediaType};base64,${base64Of(bytes)}`
  );
});

const withPictureTexts = Effect.fnUntraced(function* withPictureTexts(
  files: Pick<Files["Service"], "byId" | "bytesOf">,
  data: Schema.Json
) {
  const fileIds = [...new Set(collected(data, keptFileIdOf))];
  const texts = new Map(
    yield* Effect.forEach(
      fileIds,
      (fileId) =>
        Effect.map(
          pictureTextOf(files, fileId),
          (text) => [fileId, Option.getOrNull(text)] as const
        ),
      { concurrency: "unbounded" }
    )
  );
  return mappedData(data, (part) =>
    Option.map(keptFileIdOf(part), (fileId) => texts.get(fileId) ?? null)
  );
});

export const withPicturesOfResearch = (
  files: Pick<Files["Service"], "byId" | "bytesOf">,
  sources: readonly FrozenSource[],
  values: readonly PageValue[]
) => {
  const research = new Set(sources.filter(isResearch).map(({ name }) => name));
  return Effect.forEach(values, (value) =>
    research.has(value.source)
      ? Effect.map(withPictureTexts(files, value.data), (data) => ({
          ...value,
          data,
        }))
      : Effect.succeed(value)
  );
};
