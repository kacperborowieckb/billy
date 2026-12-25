import { Effect, Schema } from "effect";

import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { refused } from "./page-refused.ts";
import type { DeclaredSource } from "./page-source.ts";

export const ServiceLeftOutSchema = Schema.Struct({
  connection: Schema.String,
  because: Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u)),
    Schema.annotate({
      description:
        "Why nothing in this service belongs to what the Owner wants to see.",
    })
  ),
});

export type ServiceLeftOut = typeof ServiceLeftOutSchema.Type;

export const forgottenServicesMessageOf = (names: readonly string[]) =>
  `The page does not read these connected services, and servicesLeftOut does not say why: ${names.join(", ")}. The Owner then takes the page for complete. For each one, think about what it holds for the words of the Owner, such as the events of the days that the page is about. When it holds a part of the answer, read it and add a source of the kind service. Else name it in servicesLeftOut with the reason.`;

const connectionsOf = (sources: readonly DeclaredSource[]) =>
  sources.flatMap((source) =>
    source.kind === "service" ? [source.read.connection] : []
  );

export const refuseForgottenServices = (
  { catalog, states }: Pick<McpToolServices, "catalog" | "states">,
  {
    sources,
    servicesLeftOut,
    readByJob,
  }: {
    readonly sources: readonly DeclaredSource[];
    readonly servicesLeftOut: readonly ServiceLeftOut[];
    readonly readByJob: readonly string[];
  }
) => {
  const thoughtOf = new Set([
    ...connectionsOf(sources),
    ...servicesLeftOut.map(({ connection }) => connection),
    ...readByJob,
  ]);
  const forgotten = catalog
    .map(({ catalogId }) => catalogId)
    .filter(
      (catalogId) =>
        states.get(catalogId) === "ready" && !thoughtOf.has(catalogId)
    );
  return forgotten.length > 0
    ? Effect.fail(refused(forgottenServicesMessageOf(forgotten)))
    : Effect.void;
};
