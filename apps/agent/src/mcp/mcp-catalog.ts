import { Schema } from "effect";

import { timeFormats } from "../bounded-value.ts";
import { mcpAlwaysAskFields } from "./mcp-always-ask.ts";
import { mcpAnnotationKinds, mcpToolKinds } from "./mcp-annotation-kind.ts";
import { McpApprovalReadSchema } from "./mcp-approval-read.ts";
import { McpArgumentRequirementSchema } from "./mcp-argument-requirement.ts";
import {
  McpAuthorizationRequestSchema,
  refusedParameterNamesOf,
} from "./mcp-authorization-request.ts";
import { McpDataNoticeSchema } from "./mcp-connect-notice.ts";
import {
  McpGrantBoundsSchema,
  McpOutcomeSchema,
  mcpContainerLookupProblemsOf,
  mcpGrantProblemsOf,
} from "./mcp-grant-bounds.ts";
import {
  McpInverseSchema,
  McpPinnedDefinitionSchema,
  mcpInverseProblemsOf,
} from "./mcp-inverse.ts";
import { McpSelectedKindSchema } from "./mcp-selected-kind.ts";
import { McpSignInSchema } from "./mcp-sign-in.ts";
import {
  parsedSummaryPlaceholder,
  shownPathsOf,
  summaryOptionalPartPattern,
  summaryPlaceholderPattern,
} from "./mcp-summary-template.ts";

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

const minPollSeconds = 60;
const catalogIdPattern = /^[a-z][a-z0-9_]{0,31}$/u;
const toolNamePattern = /^[A-Za-z0-9_.-]{1,128}$/u;
const fieldNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/u;
const maxSummaryTemplateLength = 300;
const maxModelNoteLength = 300;
const fingerprintPattern = /^[A-Za-z0-9_-]{43}$/u;

const McpFieldNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(fieldNamePattern))
);

const McpConfirmationAnswerSchema = Schema.Struct({
  field: McpFieldNameSchema,
  value: Schema.Union([
    Schema.Literal(true),
    Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  ]),
});

export type McpConfirmationAnswer = typeof McpConfirmationAnswerSchema.Type;

const McpToolNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(toolNamePattern))
);

export const isMcpCatalogToolName = Schema.is(McpToolNameSchema);

const McpFingerprintSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(fingerprintPattern))
);

const McpDraftedToolSchema = Schema.Struct({
  annotationKind: Schema.Literals(mcpAnnotationKinds),
  fingerprint: McpFingerprintSchema,
  absent: Schema.optionalKey(Schema.Literal(true)),
});

const McpCatalogToolSchema = Schema.Struct({
  name: McpToolNameSchema,
  kind: Schema.optionalKey(Schema.Literals(mcpToolKinds)),
  kindBySelection: Schema.optionalKey(McpSelectedKindSchema),
  ...mcpAlwaysAskFields,
  grantBounds: Schema.optionalKey(McpGrantBoundsSchema),
  outcome: Schema.optionalKey(McpOutcomeSchema),
  confirmationArgument: Schema.optionalKey(McpFieldNameSchema),
  confirmationAnswer: Schema.optionalKey(McpConfirmationAnswerSchema),
  argumentRequirement: Schema.optionalKey(McpArgumentRequirementSchema),
  modelNote: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(maxModelNoteLength)
      )
    )
  ),
  fingerprint: Schema.optionalKey(McpFingerprintSchema),
  pinnedDefinition: Schema.optionalKey(McpPinnedDefinitionSchema),
  inverse: Schema.optionalKey(McpInverseSchema),
  drafted: Schema.optionalKey(McpDraftedToolSchema),
  reasonToKeep: Schema.optionalKey(
    Schema.String.pipe(Schema.check(Schema.isMinLength(1)))
  ),
  summary: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(maxSummaryTemplateLength)
      )
    )
  ),
  shortSummary: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(maxSummaryTemplateLength)
      )
    )
  ),
  approvalRead: Schema.optionalKey(McpApprovalReadSchema),
  resultIds: Schema.optionalKey(
    Schema.Struct({
      field: McpFieldNameSchema,
      shape: McpIdShapeSchema,
    })
  ),
  idArguments: Schema.optionalKey(Schema.NonEmptyArray(McpFieldNameSchema)),
  containerArgument: Schema.optionalKey(McpFieldNameSchema),
  timeArguments: Schema.optionalKey(
    Schema.Record(McpFieldNameSchema, Schema.Literals(timeFormats)).pipe(
      Schema.check(Schema.isMinProperties(1))
    )
  ),
});

export const McpCatalogEntrySchema = Schema.Struct({
  catalogId: Schema.String.pipe(
    Schema.check(Schema.isPattern(catalogIdPattern))
  ),
  displayName: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  description: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  serverUrl: Schema.String.pipe(
    Schema.check(Schema.isPattern(/^https?:\/\/\S+$/u))
  ),
  signIn: Schema.optionalKey(McpSignInSchema),
  authorizationRequest: Schema.optionalKey(McpAuthorizationRequestSchema),
  dataNotice: Schema.optionalKey(McpDataNoticeSchema),
  pollSeconds: Schema.optionalKey(
    Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(minPollSeconds)))
  ),
  tools: Schema.Array(McpCatalogToolSchema),
});

export type McpCatalogEntry = typeof McpCatalogEntrySchema.Type;
export type McpCatalogTool = McpCatalogEntry["tools"][number];

export type McpCatalog = readonly McpCatalogEntry[];

const refusingUnknownKeys = { onExcessProperty: "error" } as const;

const decodeEntry = Schema.decodeUnknownResult(
  McpCatalogEntrySchema,
  refusingUnknownKeys
);

export const mcpCatalogEntryOf = Schema.decodeUnknownSync(
  McpCatalogEntrySchema,
  refusingUnknownKeys
);

const placeholdersOf = (template: string) =>
  [...template.matchAll(summaryPlaceholderPattern)].map(
    ([, placeholder]) => placeholder ?? ""
  );

const templateProblemsOf = ({
  catalogId,
  toolName,
  template,
  kind,
  marksAllowed,
}: {
  readonly catalogId: string;
  readonly toolName: string;
  readonly template: string;
  readonly kind: "summary template" | "short summary template";
  readonly marksAllowed: boolean;
}) => {
  const problems = placeholdersOf(template)
    .filter((placeholder) => {
      const parsed = parsedSummaryPlaceholder(placeholder);
      return (
        parsed === undefined || (!marksAllowed && parsed._tag !== "Values")
      );
    })
    .map(
      (placeholder) =>
        `${catalogId} has a ${kind} for ${toolName} with the invalid placeholder {${placeholder}}`
    );
  if (/[[\]]/u.test(template.replaceAll(summaryOptionalPartPattern, ""))) {
    problems.push(
      `${catalogId} has a ${kind} for ${toolName} with an unmatched bracket`
    );
  }
  return problems;
};

const shownSlotsOf = (template: string) =>
  placeholdersOf(template).flatMap((placeholder) => {
    const parsed = parsedSummaryPlaceholder(placeholder);
    if (parsed === undefined) {
      return [];
    }
    return parsed._tag === "Range"
      ? [[parsed.from], [parsed.to]]
      : [shownPathsOf(parsed)];
  });

const leftOutPathsOf = (summary: string, shortSummary: string) => {
  const slots = shownSlotsOf(shortSummary).map((paths) => ({
    paths,
    used: false,
  }));
  return placeholdersOf(summary).flatMap((placeholder) => {
    const parsed = parsedSummaryPlaceholder(placeholder);
    if (parsed?._tag !== "Values") {
      return [];
    }
    const { paths } = parsed;
    const slot = slots.find(
      (candidate) =>
        !candidate.used &&
        candidate.paths.length === paths.length &&
        paths.every((path, index) => candidate.paths[index] === path)
    );
    if (slot !== undefined) {
      slot.used = true;
      return [];
    }
    const missing = paths.filter(
      (path) => !slots.some((candidate) => candidate.paths.includes(path))
    );
    return missing.length === 0 ? [paths.join("|")] : missing;
  });
};

const summaryProblemsOf = (catalogId: string, tool: McpCatalogTool) => {
  const problems = templateProblemsOf({
    catalogId,
    toolName: tool.name,
    template: tool.summary ?? "",
    kind: "summary template",
    marksAllowed: false,
  });
  const { shortSummary } = tool;
  if (shortSummary === undefined) {
    return problems;
  }
  problems.push(
    ...templateProblemsOf({
      catalogId,
      toolName: tool.name,
      template: shortSummary,
      kind: "short summary template",
      marksAllowed: true,
    })
  );
  if (tool.summary === undefined) {
    problems.push(
      `${catalogId} has a short summary template for ${tool.name}, which has no summary template`
    );
  } else {
    problems.push(
      ...leftOutPathsOf(tool.summary, shortSummary).map(
        (path) =>
          `${catalogId} has a short summary template for ${tool.name} that leaves out the argument ${path}, which the summary template shows`
      )
    );
  }
  return problems;
};

const authorizationProblemsOf = ({
  catalogId,
  signIn,
  authorizationRequest,
}: McpCatalogEntry) => {
  if (authorizationRequest === undefined) {
    return [];
  }
  const problems = refusedParameterNamesOf(authorizationRequest).map(
    (name) =>
      `${catalogId} sets the authorization parameter ${name}, which is invalid or which the MCP Hub sets`
  );
  if (signIn?._tag === "ApiKey") {
    problems.push(
      `${catalogId} declares an authorization request, but it signs in with an API key`
    );
  }
  return problems;
};

const approvalReadProblemsOf = (
  { catalogId, tools }: McpCatalogEntry,
  { name, approvalRead }: McpCatalogTool
) => {
  if (approvalRead === undefined) {
    return [];
  }
  const read = tools.find((tool) => tool.name === approvalRead.readTool);
  return read?.kind === "read" && read.fingerprint !== undefined
    ? []
    : [
        `${catalogId} declares an approval read for ${name} with ${approvalRead.readTool}, which is not a pinned read tool`,
      ];
};

export const mcpCatalogProblems = (entries: readonly unknown[]) => {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const decoded = decodeEntry(entry);
    if (decoded._tag === "Failure") {
      problems.push(`An MCP Catalog entry is invalid: ${decoded.failure}`);
      continue;
    }
    const { catalogId, displayName, tools } = decoded.success;
    if (displayName.includes(": ")) {
      problems.push(
        `${catalogId} has a display name that holds a colon and a space, which marks the end of the Connection name in an Approval line`
      );
    }
    if (seen.has(catalogId)) {
      problems.push(`The MCP Catalog lists ${catalogId} twice`);
    }
    seen.add(catalogId);
    problems.push(...authorizationProblemsOf(decoded.success));
    const names = new Set<string>();
    for (const tool of tools) {
      if (names.has(tool.name)) {
        problems.push(`${catalogId} lists the tool ${tool.name} twice`);
      }
      names.add(tool.name);
      problems.push(
        ...summaryProblemsOf(catalogId, tool),
        ...approvalReadProblemsOf(decoded.success, tool),
        ...mcpInverseProblemsOf(catalogId, tools, tool),
        ...mcpGrantProblemsOf(catalogId, tool),
        ...mcpContainerLookupProblemsOf(catalogId, tools, tool)
      );
      if (tool.idArguments !== undefined && tool.fingerprint === undefined) {
        problems.push(
          `${catalogId} declares id arguments for ${tool.name}, which has no pin`
        );
      }
      if (tool.timeArguments !== undefined && tool.fingerprint === undefined) {
        problems.push(
          `${catalogId} declares time arguments for ${tool.name}, which has no pin`
        );
      }
      if (
        tool.containerArgument !== undefined &&
        (tool.kind !== "read" || tool.fingerprint === undefined)
      ) {
        problems.push(
          `${catalogId} declares a container argument for ${tool.name}, which is not a pinned read tool`
        );
      }
      if (tool.resultIds !== undefined && tool.kind !== "read") {
        problems.push(
          `${catalogId} declares result ids for ${tool.name}, which is not a read tool`
        );
      }
    }
  }
  return problems;
};

export const mcpEntryOf = (catalog: McpCatalog, catalogId: string) =>
  catalog.find((entry) => entry.catalogId === catalogId);

export const mcpCatalogToolOf = (entry: McpCatalogEntry, toolName: string) =>
  entry.tools.find((tool) => tool.name === toolName);

export const mcpServerOriginOf = ({
  serverUrl,
}: Pick<McpCatalogEntry, "serverUrl">) => new URL(serverUrl).origin;

export const mcpPinsOf = (entry: McpCatalogEntry) =>
  Object.fromEntries(
    entry.tools.flatMap(({ name, fingerprint }) =>
      fingerprint === undefined ? [] : [[name, fingerprint]]
    )
  );

export const isPinnedMcpTool = (
  entry: McpCatalogEntry,
  { name, fingerprint }: { readonly name: string; readonly fingerprint: string }
) => mcpCatalogToolOf(entry, name)?.fingerprint === fingerprint;
