import { Effect, Schema } from "effect";

import type { McpCatalogEntry } from "../mcp/mcp-catalog.ts";
import { findMcpToolsToolName } from "../mcp/mcp-tool-names.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { refused } from "./page-refused.ts";
import { isDeclaredResearch } from "./page-source.ts";
import type { DeclaredSource } from "./page-source.ts";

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

export const unreadServicesNoteOf = (
  servicesLeftOut: readonly ServiceLeftOut[]
) => {
  const unread = servicesLeftOut
    .filter(({ because }) => because === "read_failed")
    .map(({ connection }) => connection);
  return unread.length === 0
    ? undefined
    : `Tell the Owner in your reply that the page has nothing from ${unread.join(", ")}, because the read failed.`;
};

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

export interface ServicesThoughtOf {
  readonly sources: readonly DeclaredSource[];
  readonly servicesLeftOut: readonly ServiceLeftOut[];
  readonly readByJob: readonly string[];
}

const readForResearch = ({
  sources,
  readByJob,
}: Pick<ServicesThoughtOf, "sources" | "readByJob">) =>
  sources.some(isDeclaredResearch) ? readByJob : [];

export const refuseForgottenServices = (
  { catalog, states }: Pick<McpToolServices, "catalog" | "states">,
  { sources, servicesLeftOut, readByJob }: ServicesThoughtOf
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
