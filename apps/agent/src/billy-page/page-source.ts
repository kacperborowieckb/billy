import { PageSourceNameSchema } from "@repo/contracts/billy-page";
import { Schema } from "effect";

import { JobStartContextSchema } from "../background-job/job-start-context.ts";
import { JobTrustSchema } from "../background-job/job-trust.ts";
import { maxScriptCharacters } from "../code-mode/run-script-tool.ts";
import { ScriptSourcesSchema } from "../code-mode/script-sources.ts";
import { FrozenReadSchema } from "../mcp/frozen-read.ts";
import { PageQuerySchema, TypedDaysReasonSchema } from "./page-query.ts";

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
  query: PageQuerySchema,
  typedDaysBecause: Schema.optionalKey(TypedDaysReasonSchema),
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
    typedDaysBecause: Schema.optionalKey(TypedDaysReasonSchema),
  });

const DeclaredServiceSourceSchema = serviceSourceSchemaOf(
  Schema.Struct(DeclaredReadFields)
);

const FrozenServiceSourceSchema = serviceSourceSchemaOf(FrozenReadSchema);

const {
  goal,
  earlierOwnerMessages,
  messageEventIds,
  earlierResults,
  forwards,
  fileIds,
} = JobStartContextSchema.fields;

const ResearchRequestSchema = Schema.Struct({
  goal,
  earlierOwnerMessages,
  messageEventIds,
  earlierResults,
  forwards,
  fileIds,
  askedInEventId: Schema.String,
});

export type ResearchRequest = typeof ResearchRequestSchema.Type;

export const ResearchDataSchema = Schema.Record(Schema.String, Schema.Json);

export type ResearchData = typeof ResearchDataSchema.Type;

const ResearchNameAndLabel = {
  kind: Schema.Literal("research"),
  ...NameAndLabel,
};

const DeclaredResearchSchema = Schema.Struct({
  ...ResearchNameAndLabel,
  data: ResearchDataSchema,
});

const FrozenResearchSchema = Schema.Struct({
  ...ResearchNameAndLabel,
  fields: Schema.String,
  request: ResearchRequestSchema,
  madeWith: JobTrustSchema,
  laterWords: Schema.optionalKey(Schema.Array(Schema.String)),
  cutInCall: Schema.optionalKey(Schema.String),
});

const haveOneNameEach = (sources: readonly { readonly name: string }[]) =>
  new Set(sources.map(({ name }) => name)).size === sources.length;

const oneNameEach = Schema.makeFilter(haveOneNameEach, {
  message: "each source needs its own name",
});

const haveOneResearch = (sources: readonly { readonly kind: string }[]) =>
  sources.filter(({ kind }) => kind === "research").length <= 1;

const oneResearch = Schema.makeFilter(haveOneResearch, {
  message: "a page has at most one source of the kind research",
});

const KeptSourceSchema = Schema.Struct({
  kind: Schema.Literal("kept"),
  name: PageSourceNameSchema,
  leaveOut: Schema.optionalKey(
    Schema.Array(Schema.String).pipe(
      Schema.annotate({
        description:
          "For a source of research: the items to take out of its result, by their place, such as books.1 for the second book.",
      })
    )
  ),
});

const DeclaredLiveSourceSchema = Schema.Union([
  QuerySourceSchema,
  ScriptSourceSchema,
  DeclaredServiceSourceSchema,
]);

const DeclaredSourceSchema = Schema.Union([
  QuerySourceSchema,
  ScriptSourceSchema,
  DeclaredServiceSourceSchema,
  DeclaredResearchSchema,
]);

const ChangedLiveSourceSchema = Schema.Union([
  DeclaredLiveSourceSchema,
  KeptSourceSchema,
]);

const ChangedSourceSchema = Schema.Union([
  DeclaredSourceSchema,
  KeptSourceSchema,
]);

const FrozenSourceSchema = Schema.Union([
  QuerySourceSchema,
  ScriptSourceSchema,
  FrozenServiceSourceSchema,
  FrozenResearchSchema,
]);

export type DeclaredSource = typeof DeclaredSourceSchema.Type;

export type ChangedSource = typeof ChangedSourceSchema.Type;

export type KeptSourceName = typeof KeptSourceSchema.Type;

export type DeclaredServiceSource = typeof DeclaredServiceSourceSchema.Type;

export type FrozenSource = typeof FrozenSourceSchema.Type;

export type FrozenQuery = typeof QuerySourceSchema.Type;

export type FrozenScript = typeof ScriptSourceSchema.Type;

export type FrozenServiceSource = typeof FrozenServiceSourceSchema.Type;

export type DeclaredResearch = typeof DeclaredResearchSchema.Type;

export type FrozenResearch = typeof FrozenResearchSchema.Type;

export type LiveSource = Exclude<FrozenSource, FrozenResearch>;

export const ChangedLiveSourcesSchema = Schema.Array(
  ChangedLiveSourceSchema
).pipe(Schema.check(oneNameEach));

export const ChangedSourcesSchema = Schema.Array(ChangedSourceSchema).pipe(
  Schema.check(oneNameEach, oneResearch)
);

const FrozenSourcesJson = Schema.fromJsonString(
  Schema.Array(FrozenSourceSchema).pipe(Schema.check(oneNameEach))
);

export const encodeFrozenSources = Schema.encodeSync(FrozenSourcesJson);

export const decodeFrozenSources = Schema.decodeUnknownSync(FrozenSourcesJson);

export const isResearch = (source: FrozenSource): source is FrozenResearch =>
  source.kind === "research";

export const isSameResearch = (first: FrozenResearch, second: FrozenResearch) =>
  first.name === second.name &&
  first.fields === second.fields &&
  first.cutInCall === second.cutInCall &&
  first.request.askedInEventId === second.request.askedInEventId;

export const isDeclaredResearch = (
  source: DeclaredSource
): source is DeclaredResearch => source.kind === "research";

export const shownDeclarationOf = (source: FrozenSource) => {
  if (source.kind === "research") {
    const { kind, name, label, fields } = source;
    return { kind, name, label, fields };
  }
  if (source.kind !== "service") {
    return source;
  }
  const { expectedFingerprint: _setByCodeAtMaking, ...read } = source.read;
  return { ...source, read };
};

export const connectionsReadBy = (sources: readonly FrozenSource[]) => [
  ...new Set(
    sources.flatMap((source) => {
      if (source.kind === "research") {
        return source.madeWith.ownAccountsRead;
      }
      return source.kind === "service" ? [source.read.connection] : [];
    })
  ),
];
