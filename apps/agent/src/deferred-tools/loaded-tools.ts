import { Option, Schema } from "effect";

import { currentToolNameOf } from "../settings/earlier-setting-calls.ts";

const loadWays = ["name", "group", "keyword"] as const;

export type LoadWay = (typeof loadWays)[number];

export const LoadedToolsSchema = Schema.Struct({
  loaded: Schema.Array(
    Schema.Struct({ tool: Schema.String, by: Schema.Literals(loadWays) })
  ),
  alreadyAvailable: Schema.optionalKey(Schema.Array(Schema.String)),
  noMatchCount: Schema.optionalKey(Schema.Int),
  groups: Schema.optionalKey(Schema.Array(Schema.String)),
});

export type LoadedTools = typeof LoadedToolsSchema.Type;

const decodeLoadedTools = Schema.decodeUnknownOption(LoadedToolsSchema);

export const loadedToolNamesOf = (output: unknown): readonly string[] =>
  decodeLoadedTools(output).pipe(
    Option.map(({ loaded }) => [
      ...new Set(loaded.map(({ tool }) => currentToolNameOf(tool))),
    ]),
    Option.getOrElse(() => [])
  );
