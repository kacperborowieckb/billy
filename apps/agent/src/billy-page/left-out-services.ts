import { Effect, Schema } from "effect";

import type { McpCatalogEntry } from "../mcp/mcp-catalog.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import { stateText } from "../mcp/mcp-tool-services.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { refused } from "./page-refused.ts";
import { isDeclaredResearch } from "./page-source.ts";
import type { DeclaredSource } from "./page-source.ts";
import type { PageRun } from "./refused-looks.ts";

const leftOutReasons = [
  "holds_nothing_for_this_page",
  "owner_left_it_out",
  "read_failed",
] as const;

export const ServiceLeftOutSchema = Schema.Struct({
  connection: Schema.String,
  because: Schema.Literals(leftOutReasons).pipe(
    Schema.annotate({
      description:
        "holds_nothing_for_this_page: nothing that this kind of service holds belongs to what the Owner wants to see. owner_left_it_out: the Owner said in their own words that they do not want it on the page. read_failed: you read it in this run, and the read failed. A service that you did not read yet has no reason: read it.",
    })
  ),
});

export type ServiceLeftOut = typeof ServiceLeftOutSchema.Type;

type NamedService = Pick<McpCatalogEntry, "catalogId" | "description">;

export const forgottenServicesMessageOf = (services: readonly NamedService[]) =>
  `The page does not read these connected services, and servicesLeftOut does not say why: ${services.map(({ catalogId, description }) => `${catalogId} (${description})`).join("; ")}. The Owner then takes the page for complete. For each one, think about what it holds for the words of the Owner, such as the events of the days that the page is about. When it holds a part of the answer, find its read tool with ${findMcpToolsToolName}, read it now, and add a source of the kind service. Else name it in servicesLeftOut with the reason.`;

export interface ServiceNotOnPage {
  readonly service: string;
  readonly holds: string;
  readonly because: ServiceLeftOut["because"];
}

export interface ServicesOfPage {
  readonly onPage: readonly string[];
  readonly notOnPage: readonly ServiceNotOnPage[];
}

const connectionsOf = (sources: readonly DeclaredSource[]) =>
  sources.flatMap((source) =>
    source.kind === "service" ? [source.read.connection] : []
  );

export interface ReadsOfRun {
  readonly answered: ReadonlySet<string>;
  readonly failed: ReadonlySet<string>;
}

export const readsOfRun = Effect.fnUntraced(function* readsOfRun(
  journal: McpToolServices["journal"],
  { eventId, jobId }: PageRun
) {
  const entries = yield* (
    jobId === undefined
      ? journal.readForEvent(eventId)
      : journal.readForJob(jobId)
  ).pipe(Effect.orDie);
  const reads = entries.flatMap(({ record }) =>
    record._tag === "McpToolCalled" && record.callClass === "Read"
      ? [record]
      : []
  );
  const servicesOf = (calls: typeof reads) =>
    new Set(calls.map(({ catalogId }) => catalogId));
  return {
    answered: servicesOf(reads.filter(({ status }) => status === "done")),
    failed: servicesOf(
      reads.filter(
        ({ status }) => status === "failed" || status === "timed_out"
      )
    ),
  } satisfies ReadsOfRun;
});

export interface ServicesThoughtOf {
  readonly sources: readonly DeclaredSource[];
  readonly servicesLeftOut: readonly ServiceLeftOut[];
  readonly readByJob: readonly string[];
  readonly readsOfRun: ReadsOfRun;
}

const readForResearch = ({
  sources,
  readByJob,
}: Pick<ServicesThoughtOf, "sources" | "readByJob">) =>
  sources.some(isDeclaredResearch) ? readByJob : [];

const whyNothingFrom = (
  catalogId: string,
  { states }: Pick<McpToolServices, "states">,
  { sources, servicesLeftOut, readByJob, readsOfRun: reads }: ServicesThoughtOf
) => {
  const state = states.get(catalogId);
  const because = servicesLeftOut.find(
    ({ connection }) => connection === catalogId
  )?.because;
  if (
    state === undefined ||
    because === "owner_left_it_out" ||
    connectionsOf(sources).includes(catalogId)
  ) {
    return;
  }
  const inResearch =
    sources.some(isDeclaredResearch) && reads.answered.has(catalogId);
  if (state !== "ready") {
    return inResearch ? undefined : `it is ${stateText[state]}`;
  }
  const failedInJob =
    because === undefined &&
    readForResearch({ sources, readByJob }).includes(catalogId) &&
    reads.failed.has(catalogId) &&
    !inResearch;
  if (because === "read_failed" || failedInJob) {
    return "the read failed";
  }
  return because === undefined
    ? undefined
    : "you judged that it holds nothing for this page";
};

export const missingServicesNoteOf = (
  services: Pick<McpToolServices, "catalog" | "states">,
  thoughtOf: ServicesThoughtOf
) => {
  const missing = services.catalog.flatMap(({ catalogId, displayName }) => {
    const reason = whyNothingFrom(catalogId, services, thoughtOf);
    return reason === undefined ? [] : [`${displayName} (${reason})`];
  });
  return missing.length === 0
    ? undefined
    : `Tell the Owner in one short sentence of your reply that the page has nothing from these connected services, and why: ${missing.join("; ")}.`;
};

export const falseFailedReadsMessageOf = (services: readonly string[]) =>
  `servicesLeftOut says read_failed for ${services.join(", ")}, but no read of it failed in this run. Read it now with ${callMcpToolToolName}, and add a source of the kind service when it holds a part of the answer. When the read waits for the Owner, ask them to tap, and make the page after it. Else give the reason that is true.`;

export const refuseFalseFailedReads = (
  { states }: Pick<McpToolServices, "states">,
  {
    sources,
    servicesLeftOut,
    readsOfRun: reads,
  }: Pick<ServicesThoughtOf, "readsOfRun" | "servicesLeftOut" | "sources">
) => {
  const onPage = connectionsOf(sources);
  const neverFailed = servicesLeftOut
    .filter(
      ({ connection, because }) =>
        because === "read_failed" &&
        states.get(connection) === "ready" &&
        !onPage.includes(connection) &&
        !reads.failed.has(connection)
    )
    .map(({ connection }) => connection);
  return neverFailed.length > 0
    ? Effect.fail(refused(falseFailedReadsMessageOf(neverFailed)))
    : Effect.void;
};

export const refuseForgottenServices = (
  { catalog, states }: Pick<McpToolServices, "catalog" | "states">,
  {
    sources,
    servicesLeftOut,
    readByJob,
  }: Pick<ServicesThoughtOf, "readByJob" | "servicesLeftOut" | "sources">
) => {
  const thoughtOf = new Set([
    ...connectionsOf(sources),
    ...servicesLeftOut.map(({ connection }) => connection),
    ...readForResearch({ sources, readByJob }),
  ]);
  const forgotten = catalog.filter(
    ({ catalogId }) =>
      states.get(catalogId) === "ready" && !thoughtOf.has(catalogId)
  );
  return forgotten.length > 0
    ? Effect.fail(refused(forgottenServicesMessageOf(forgotten)))
    : Effect.void;
};

const refusableReasons: ReadonlySet<ServiceLeftOut["because"]> = new Set([
  "holds_nothing_for_this_page",
  "owner_left_it_out",
]);

export const servicesOfPage = (
  { catalog, states }: Pick<McpToolServices, "catalog" | "states">,
  {
    sources,
    servicesLeftOut,
  }: Pick<ServicesThoughtOf, "sources" | "servicesLeftOut">
): ServicesOfPage => {
  const ready = catalog.filter(
    ({ catalogId }) => states.get(catalogId) === "ready"
  );
  const onPage = new Set(connectionsOf(sources));
  const leftOut = new Map(
    servicesLeftOut
      .filter(({ connection }) => !onPage.has(connection))
      .map(({ connection, because }) => [connection, because])
  );
  return {
    onPage: ready
      .filter(({ catalogId }) => onPage.has(catalogId))
      .map(({ displayName }) => displayName),
    notOnPage: ready.flatMap(({ catalogId, displayName, description }) => {
      const because = leftOut.get(catalogId);
      return because !== undefined && refusableReasons.has(because)
        ? [{ service: displayName, holds: description, because }]
        : [];
    }),
  };
};
