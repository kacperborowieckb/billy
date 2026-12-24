import { Effect, Option } from "effect";

import { forModelOf } from "../code-mode/script-taint.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import { billyPagesToolName } from "./billy-page-values.ts";
import {
  chatPagesDescription,
  jobPagesDescription,
} from "./billy-pages-description.ts";
import { ChatPagesInput, JobPagesInput } from "./billy-pages-input.ts";
import type { BillyPagesCall } from "./billy-pages-input.ts";
import { ownAccountsOutputOf } from "./billy-pages-result-sources.ts";
import type { StoredPage } from "./billy-pages.ts";
import { copyCurrentPage } from "./copy-current-page.ts";
import type { CurrentCopyRequest } from "./copy-current-page.ts";
import { makePage } from "./make-page.ts";
import type { DeclaredPage, MakePageServices } from "./make-page.ts";
import { serviceReadOfTurn } from "./making-service-reads.ts";
import type { PageResearch } from "./page-research.ts";
import { connectionsReadBy, shownDeclarationOf } from "./page-source.ts";
import { recordIdsOfParts, taintOfParts, textForModel } from "./page-taint.ts";
import type { RecordSourceServices } from "./read-page-source.ts";
import { stagePageUpdate } from "./stage-page-update.ts";
import type { StagePageUpdateServices } from "./stage-page-update.ts";

export const pageNotReadyMessage =
  "The page could not be made or read. Tell the Owner that it did not work.";

export const unknownPageMessage =
  "No page has this id. Call billy_pages with op list and use an id that it returns.";

export const incompletePageMessage =
  "The page is not stored. op make needs request, name, locale, layout, and sources.";

export const cardComesNext =
  "Code sends the card with the Open button after your reply. Say in one short sentence what the page shows, with no number, no link, and no word about the card itself.";

export const updateComesNext =
  "The page gets this result when the job finishes, and code sends its card. Now finish the job with one short sentence.";

export const fileComesNext =
  "Code sends the file after your reply. Say in one short sentence that the file comes, with no number and no link.";

export const incompleteCopyMessage =
  "No file is made. op copy needs pageId and form.";

export interface BillyPagesToolServices
  extends
    Omit<StagePageUpdateServices, "sources">,
    Omit<RecordedToolServices, "eventId"> {
  readonly sources: RecordSourceServices;
}

const contentOf = ({
  request,
  name,
  locale,
  layout,
  sources,
}: BillyPagesCall) =>
  request === undefined ||
  name === undefined ||
  locale === undefined ||
  layout === undefined ||
  sources === undefined
    ? Option.none<DeclaredPage>()
    : Option.some<DeclaredPage>({ request, name, locale, layout, sources });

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
    sources: page.sources.map(shownDeclarationOf),
    lastValues: values.map(({ source, data, readAt }) => ({
      source,
      data,
      readAt,
    })),
  };
  return {
    ...listedPageOf(page),
    page: forModelOf(content, taintOfParts([page, ...values])),
    ...ownAccountsOutputOf([
      ...connectionsReadBy(page.sources),
      ...values.flatMap(({ ownAccounts }) => ownAccounts),
    ]),
  };
});

export const jobUpdatesOnePageMessage =
  "This job updates one page, so it makes no other page. Give the new result with op update.";

export const noPageToUpdateMessage =
  "This job updates no page. Only the Update button on a page starts the job that gives it a new result. Make a new page, or send the card of the page with op send.";

export const noUpdateDataMessage =
  "op update needs data with the new result. The page keeps its old result.";

interface PagesRun {
  readonly eventId: string;
  readonly research: PageResearch | undefined;
}

const copyStoredPage = Effect.fnUntraced(function* copyStoredPage(
  services: MakePageServices,
  request: CurrentCopyRequest
) {
  const { pageId, version } = request.page;
  yield* copyCurrentPage(services, request).pipe(
    Effect.catchTag("PageNotCopied", ({ ownerText }) =>
      Effect.fail(
        new ToolFailed({
          message: `No file is made. Tell the Owner: ${ownerText}`,
        })
      )
    )
  );
  return { pageId, version, status: "file_sent_next", next: fileComesNext };
});

const runCall = (
  services: BillyPagesToolServices,
  { eventId, research }: PagesRun
) => {
  const turnOf = ({ nestedCalls, turnTrust }: WorkCall) => ({
    eventId,
    deadlineAtMillis: nestedCalls?.deadlineAtMillis,
    research,
    trustLevel: turnTrust?.current() ?? ("untrusted" as const),
    readUntrustedFileText: turnTrust?.gotUntrustedFileText() ?? true,
  });
  const makingWith = (workCall: WorkCall): StagePageUpdateServices => ({
    ...services,
    sources: {
      ...services.sources,
      readService: serviceReadOfTurn(services.mcp, workCall),
    },
  });
  const cardEventId = research?.jobId ?? eventId;
  return Effect.fnUntraced(function* runCallEffect(
    call: BillyPagesCall,
    workCall: WorkCall
  ) {
    switch (call.op) {
      case "make": {
        const content = contentOf(call);
        if (Option.isNone(content)) {
          return yield* new ToolFailed({ message: incompletePageMessage });
        }
        if (research?.updates !== undefined) {
          return yield* new ToolFailed({ message: jobUpdatesOnePageMessage });
        }
        const page = yield* makePage(
          makingWith(workCall),
          content.value,
          turnOf(workCall)
        );
        return { ...page, status: "stored", next: cardComesNext };
      }
      case "list": {
        const pages = yield* services.pages.list;
        return {
          pages: pages.map(listedPageOf),
          ...ownAccountsOutputOf([
            ...connectionsReadBy(pages.flatMap(({ sources }) => sources)),
            ...(yield* services.pages.ownAccountsInValues),
          ]),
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
        yield* services.pages.requestCard(pageId, cardEventId);
        return { pageId, version, status: "sent_next", next: cardComesNext };
      }
      case "update": {
        if (research?.updates === undefined) {
          return yield* new ToolFailed({ message: noPageToUpdateMessage });
        }
        if (call.data === undefined) {
          return yield* new ToolFailed({ message: noUpdateDataMessage });
        }
        const pageId = yield* stagePageUpdate(makingWith(workCall), call.data, {
          ...turnOf(workCall),
          research,
        });
        return { pageId, status: "ready", next: updateComesNext };
      }
      case "copy": {
        const { form } = call;
        if (form === undefined) {
          return yield* new ToolFailed({ message: incompleteCopyMessage });
        }
        const page = yield* pageNamed(services, call);
        return yield* copyStoredPage(makingWith(workCall), {
          page,
          form,
          eventId,
        });
      }
      default: {
        return call.op satisfies never;
      }
    }
  });
};

export const billyPagesTool = (
  services: BillyPagesToolServices,
  run: PagesRun
) =>
  recordedTool(
    {
      eventId: run.eventId,
      progress: services.progress,
      redactor: services.redactor,
    },
    {
      name: billyPagesToolName,
      ability: {
        group: "Pages",
        hint: "Make, find, or send a page with live values of records and services.",
      },
      description:
        run.research === undefined ? chatPagesDescription : jobPagesDescription,
      inputSchema: run.research === undefined ? ChatPagesInput : JobPagesInput,
      callClass: "Read",
      failureMessage: pageNotReadyMessage,
      runsOutsideTransaction: true,
      work: runCall(services, run),
    }
  );
