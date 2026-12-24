import { PageSourceNameSchema } from "@repo/contracts/billy-page";
import { Schema } from "effect";

import { maxScriptCharacters } from "../code-mode/run-script-tool.ts";
import { ScriptSourcesSchema } from "../code-mode/script-sources.ts";
import { MetricSchema } from "../routine/metric.ts";

const NameAndLabel = {
  name: PageSourceNameSchema,
  label: Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u))),
};

const QuerySourceSchema = Schema.Struct({
  kind: Schema.Literal("query"),
  ...NameAndLabel,
  routineId: Schema.String,
  query: MetricSchema,
});

const ScriptSourceSchema = Schema.Struct({
  kind: Schema.Literal("script"),
  ...NameAndLabel,
  sources: ScriptSourcesSchema,
  script: Schema.String.pipe(
    Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxScriptCharacters))
  ),
});

const haveOneNameEach = (sources: readonly { readonly name: string }[]) =>
  new Set(sources.map(({ name }) => name)).size === sources.length;

export const DeclaredSourceSchema = Schema.Union([
  QuerySourceSchema,
  ScriptSourceSchema,
]);

export type DeclaredSource = typeof DeclaredSourceSchema.Type;

export type DeclaredQuery = typeof QuerySourceSchema.Type;

export type DeclaredScript = typeof ScriptSourceSchema.Type;

export const DeclaredSourcesSchema = Schema.Array(DeclaredSourceSchema).pipe(
  Schema.check(
    Schema.makeFilter(haveOneNameEach, {
      message: "each source needs its own name",
    })
  )
);

const DeclaredSourcesJson = Schema.fromJsonString(DeclaredSourcesSchema);

export const encodeDeclaredSources = Schema.encodeSync(DeclaredSourcesJson);

export const decodeDeclaredSources =
  Schema.decodeUnknownSync(DeclaredSourcesJson);
