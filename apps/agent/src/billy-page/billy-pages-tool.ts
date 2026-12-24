import { Effect, Option } from "effect";

import { forModelOf } from "../code-mode/script-taint.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import { billyPagesToolName } from "./billy-page-values.ts";
import { billyPagesDescription } from "./billy-pages-description.ts";
import { BillyPagesInput } from "./billy-pages-input.ts";
import type { BillyPagesCall } from "./billy-pages-input.ts";
import { ownAccountsOutputOf } from "./billy-pages-result-sources.ts";
import type { StoredPage } from "./billy-pages.ts";
import { makePage } from "./make-page.ts";
import type { DeclaredPage, MakePageServices } from "./make-page.ts";
import { serviceReadOfTurn } from "./making-service-reads.ts";
import { connectionsReadBy, declaredSourceOf } from "./page-source.ts";
import { recordIdsOfParts, taintOfParts, textForModel } from "./page-taint.ts";
import type { RecordSourceServices } from "./read-page-source.ts";

export const pageNotReadyMessage =
  "The page could not be made or read. Tell the Owner that it did not work.";

export const unknownPageMessage =
  "No page has this id. Call billy_pages with op list and use an id that it returns.";

export const incompletePageMessage =
  "The page is not stored. op make needs name, locale, layout, and sources.";

export const cardComesNext =
  "Code sends the card with the Open button after your reply. Say in one short sentence what the page shows, with no number, no link, and no word about the card itself.";

export interface BillyPagesToolServices
  extends
    Omit<MakePageServices, "sources">,
    Omit<RecordedToolServices, "eventId"> {
  readonly sources: RecordSourceServices;
}

const contentOf = ({ name, locale, layout, sources }: BillyPagesCall) =>
  name === undefined ||
  locale === undefined ||
  layout === undefined ||
  sources === undefined
    ? Option.none<DeclaredPage>()
    : Option.some<DeclaredPage>({ name, locale, layout, sources });

const listedPageOf = (page: StoredPage) => ({
  pageId: page.pageId,
  name: textForModel(page.name, page),
  version: page.version,
  changedAt: page.changedAt,
  lastOpenedAt: page.lastOpenedAt ?? null,
});

const pageNamed = Effect.fnUntraced(function* pageNamed(
  { pages }: BillyPagesToolServices,
  { pageId }: BillyPagesCall
) {
  const page =
    pageId === undefined
      ? Option.none<StoredPage>()
      : yield* pages.byId(pageId);
  return Option.isNone(page)
    ? yield* new ToolFailed({ message: unknownPageMessage })
    : page.value;
});

const readStoredPage = Effect.fnUntraced(function* readStoredPage(
  services: BillyPagesToolServices,
  page: StoredPage,
  eventId: string
) {
  const values = yield* services.pages.lastValuesOf(page);
  yield* services.recordReads(
    [page.pageId, ...recordIdsOfParts(values)],
    eventId
  );
  const content = {
    layout: page.layout,
    sources: page.sources.map(declaredSourceOf),
    lastValues: values.map(({ source, data, readAt }) => ({
      source,
      data,
      readAt,
    })),
  };
  return {
    ...listedPageOf(page),
    page: forModelOf(content, taintOfParts([page, ...values])),
    ...ownAccountsOutputOf(connectionsReadBy(page.sources)),
  };
});

const runCall = (services: BillyPagesToolServices, eventId: string) =>
  Effect.fnUntraced(function* runCallEffect(
    call: BillyPagesCall,
    workCall: WorkCall
  ) {
    switch (call.op) {
      case "make": {
        const content = contentOf(call);
        if (Option.isNone(content)) {
          return yield* new ToolFailed({ message: incompletePageMessage });
        }
        const { toolCallId, turnTrust } = workCall;
        const making: MakePageServices = {
          ...services,
          sources: {
            ...services.sources,
            readService: serviceReadOfTurn(services.mcp, workCall),
          },
        };
        const page = yield* makePage(making, content.value, {
          eventId,
          toolCallId,
          trustLevel: turnTrust?.current() ?? "untrusted",
          readUntrustedFileText: turnTrust?.gotUntrustedFileText() ?? true,
        });
        return { ...page, status: "stored", next: cardComesNext };
      }
      case "list": {
        const pages = yield* services.pages.list;
        return {
          pages: pages.map(listedPageOf),
          ...ownAccountsOutputOf(
            connectionsReadBy(pages.flatMap(({ sources }) => sources))
          ),
        };
      }
      case "read": {
        return yield* readStoredPage(
          services,
          yield* pageNamed(services, call),
          eventId
        );
      }
      case "send": {
        const { pageId, version } = yield* pageNamed(services, call);
        yield* services.pages.requestCard(pageId, eventId);
        return { pageId, version, status: "sent_next", next: cardComesNext };
      }
      default: {
        return call.op satisfies never;
      }
    }
  });

export const billyPagesTool = (
  services: BillyPagesToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: billyPagesToolName,
      ability: {
        group: "Pages",
        hint: "Make, find, or send a page with live values of records and services.",
      },
      description: billyPagesDescription,
      inputSchema: BillyPagesInput,
      callClass: "Read",
      failureMessage: pageNotReadyMessage,
      runsOutsideTransaction: true,
      work: runCall(services, eventId),
    }
  );
