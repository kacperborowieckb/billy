import { Effect } from "effect";

import { isPinnedMcpTool } from "../mcp/mcp-catalog.ts";
import type { McpCatalogEntry } from "../mcp/mcp-catalog.ts";
import { mcpToolKindOf } from "../mcp/mcp-tool-kind.ts";
import { findMcpToolsToolName } from "../mcp/mcp-tool-names.ts";
import { stateText } from "../mcp/mcp-tool-services.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import type { Note } from "../notes/notes.ts";
import { defaultSearchLimit } from "../notes/search-notes-tool.ts";
import type { StoredRoutine } from "../routine/routines.ts";
import { otherPagesInFacts } from "./billy-pages-messages.ts";
import type { ListedPage } from "./billy-pages.ts";
import type { MakePageServices } from "./make-page.ts";
import { pageListLimit } from "./page-list-limits.ts";
import { taintOfParts, textForModel } from "./page-taint.ts";
import { pagesForRequest } from "./pages-for-request.ts";
import type { RecordSourceServices } from "./read-page-source.ts";

export interface PageFactsServices extends Pick<
  MakePageServices,
  "mcp" | "pages" | "recordReads"
> {
  readonly sources: Pick<RecordSourceServices, "stores">;
}

const noteLineOf = ({ text }: Note) => `- ${text}`;

const routineLineOf = ({ routineId, name, trackers }: StoredRoutine) => {
  const fields = trackers.flatMap((tracker) =>
    tracker.fields.map(({ key, unit }) =>
      unit === undefined ? key : `${key} (in ${unit})`
    )
  );
  return `- ${name}, routineId ${routineId}, fields: ${fields.join(", ")}`;
};

const pageLineOf = ({ pageId, name, trustLevel }: ListedPage) =>
  trustLevel === "untrusted"
    ? `- pageId ${pageId}, with a name from outside text that op list shows`
    : `- ${JSON.stringify(name)}, pageId ${pageId}`;

type ConnectedServices = Pick<McpToolServices, "catalog" | "copies" | "states">;

const readToolNamesOf = (
  entry: McpCatalogEntry,
  { copies }: ConnectedServices
) =>
  (copies.get(entry.catalogId) ?? [])
    .filter((tool) => isPinnedMcpTool(entry, tool))
    .filter((tool) => mcpToolKindOf(entry, { tool, args: {} }) === "read")
    .map(({ name }) => name);

const serviceLinesOf = (services: ConnectedServices) =>
  services.catalog
    .filter(({ catalogId }) => services.states.get(catalogId) === "ready")
    .map((entry) => {
      const reads = readToolNamesOf(entry, services);
      const readWith =
        reads.length === 0 ? "" : ` It reads with ${reads.join(", ")}.`;
      return `- ${entry.catalogId}: ${entry.description}${readWith}`;
    });

const waitingServiceLinesOf = ({ catalog, states }: ConnectedServices) =>
  catalog.flatMap(({ catalogId, description }) => {
    const state = states.get(catalogId);
    return state === undefined || state === "ready"
      ? []
      : [`- ${catalogId}: ${description} It is ${stateText[state]}.`];
  });

const pageLinesOf = (pages: readonly ListedPage[], request: string) => {
  const shown = pagesForRequest(pages, request).slice(0, pageListLimit);
  const others = pages.length - shown.length;
  return [
    ...shown.map(pageLineOf),
    ...(others === 0 ? [] : [otherPagesInFacts(others)]),
  ];
};

const partOf = (heading: string, lines: readonly string[]) =>
  lines.length === 0 ? [] : [`${heading}\n${lines.join("\n")}`];

export const pageFactsText = Effect.fnUntraced(function* pageFactsText(
  { mcp, pages, recordReads, sources: { stores } }: PageFactsServices,
  request: string,
  eventId: string
) {
  const notes = yield* stores.notes.search({
    query: request,
    limit: defaultSearchLimit,
  });
  const routines = yield* stores.routines.list;
  const storedPages = yield* pages.list;
  yield* recordReads(
    [
      ...notes.map(({ noteId }) => noteId),
      ...routines.map(({ routineId }) => routineId),
    ],
    eventId
  );
  const records = [
    ...partOf(
      "Notes with words of the request. A target or a day in one of them belongs on the page. Read it from the Note with a Script, and leave out a Note about another subject:",
      notes.map(noteLineOf)
    ),
    ...partOf(
      "Routines. In a query, write the field without its unit. With the source name runs, one value is {{runs.result.value}}. With groupBy, runs.result.groups is a list, and each item has group and value:",
      routines.map(routineLineOf)
    ),
  ].join("\n");
  return [
    ...(records === ""
      ? []
      : [
          textForModel(
            records,
            taintOfParts(
              [...notes, ...routines].map(({ trustLevel }) => ({
                trustLevel,
                readUntrustedFileText: false,
              }))
            )
          ),
        ]),
    ...partOf(
      "Pages that the Owner has. When the request is about the subject of one of them, change that page with op change and make no second one, except when the Owner asks for a new page:",
      pageLinesOf(storedPages, request)
    ),
    ...partOf(
      `Connected services. When one holds a part of the answer, such as the events of the days that the page is about, get the input of its read tool with ${findMcpToolsToolName}, read it now, and add a source of the kind service. Name each other one in servicesLeftOut:`,
      serviceLinesOf(mcp)
    ),
    ...partOf(
      "Connected services that give nothing now, so no source can read them. The result of op make tells you to name them in your reply:",
      waitingServiceLinesOf(mcp)
    ),
  ].join("\n");
});
