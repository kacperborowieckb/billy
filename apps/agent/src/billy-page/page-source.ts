import { PageSourceNameSchema } from "@repo/contracts/billy-page";
import { Schema } from "effect";

import { maxScriptCharacters } from "../code-mode/run-script-tool.ts";
import { ScriptSourcesSchema } from "../code-mode/script-sources.ts";
import { FrozenReadSchema } from "../mcp/frozen-read.ts";
import { MetricSchema } from "../routine/metric.ts";

const NameAndLabel = {
  name: PageSourceNameSchema,
  label: Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u))),
};

const ScriptText = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxScriptCharacters))
);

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
  script: ScriptText,
});

const { expectedFingerprint: _setByCode, ...DeclaredReadFields } =
  FrozenReadSchema.fields;

const serviceSourceSchemaOf = <Read extends Schema.Struct.Fields>(
  read: Schema.Struct<Read>
) =>
  Schema.Struct({
    kind: Schema.Literal("service"),
    ...NameAndLabel,
    read,
    script: ScriptText,
  });

const DeclaredServiceSourceSchema = serviceSourceSchemaOf(
  Schema.Struct(DeclaredReadFields)
);

const FrozenServiceSourceSchema = serviceSourceSchemaOf(FrozenReadSchema);

const haveOneNameEach = (sources: readonly { readonly name: string }[]) =>
  new Set(sources.map(({ name }) => name)).size === sources.length;

const oneNameEach = Schema.makeFilter(haveOneNameEach, {
  message: "each source needs its own name",
});

const DeclaredSourceSchema = Schema.Union([
  QuerySourceSchema,
  ScriptSourceSchema,
  DeclaredServiceSourceSchema,
]);

const FrozenSourceSchema = Schema.Union([
  QuerySourceSchema,
  ScriptSourceSchema,
  FrozenServiceSourceSchema,
]);

export type DeclaredSource = typeof DeclaredSourceSchema.Type;

export type DeclaredServiceSource = typeof DeclaredServiceSourceSchema.Type;

export type FrozenSource = typeof FrozenSourceSchema.Type;

export type FrozenQuery = typeof QuerySourceSchema.Type;

export type FrozenScript = typeof ScriptSourceSchema.Type;

export type FrozenServiceSource = typeof FrozenServiceSourceSchema.Type;

export const DeclaredSourcesSchema = Schema.Array(DeclaredSourceSchema).pipe(
  Schema.check(oneNameEach)
);

const FrozenSourcesJson = Schema.fromJsonString(
  Schema.Array(FrozenSourceSchema).pipe(Schema.check(oneNameEach))
);

export const encodeFrozenSources = Schema.encodeSync(FrozenSourcesJson);

export const decodeFrozenSources = Schema.decodeUnknownSync(FrozenSourcesJson);

export const declaredSourceOf = (source: FrozenSource): DeclaredSource => {
  if (source.kind !== "service") {
    return source;
  }
  const { expectedFingerprint: _setByCodeAtMaking, ...read } = source.read;
  return { ...source, read };
};

export const connectionsReadBy = (sources: readonly FrozenSource[]) => [
  ...new Set(
    sources.flatMap((source) =>
      source.kind === "service" ? [source.read.connection] : []
    )
  ),
];
