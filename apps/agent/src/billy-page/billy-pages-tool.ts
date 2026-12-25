import type { JSONValue } from "ai";
import { Effect } from "effect";
import type { Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { PageInverse } from "../receipt/page-inverse.ts";
import { billyPagesToolName } from "./billy-page-values.ts";
import {
  chatPagesDescription,
  jobPagesDescription,
} from "./billy-pages-description.ts";
import { ChatPagesInput, JobPagesInput } from "./billy-pages-input.ts";
import type { BillyPagesCall } from "./billy-pages-input.ts";
import { ownAccountsOutputOf } from "./billy-pages-result-sources.ts";
import {
  changeWordsOf,
  decidingValuesOf,
  isChangeOfPage,
  pageNamed,
  summaryOf,
  targetLabelOf,
  targetOfCall,
  targetStateOf,
  unknownPageMessage,
} from "./billy-pages-target.ts";
import type { PagesTarget } from "./billy-pages-target.ts";
import type { StoredPage } from "./billy-pages.ts";
import { changePage } from "./change-page.ts";
import type { ChangePageServices } from "./change-page.ts";
import { copyCurrentPage } from "./copy-current-page.ts";
import type { CurrentCopyRequest } from "./copy-current-page.ts";
import type { LaterWords } from "./later-words.ts";
import { unreadServicesNoteOf } from "./left-out-services.ts";
import { makePage } from "./make-page.ts";
import type { MakePageServices, NewPage } from "./make-page.ts";
import { serviceReadOfTurn } from "./making-service-reads.ts";
import type { PageResearch } from "./page-research.ts";
import { connectionsReadBy } from "./page-source.ts";
import type { ChangedSource, DeclaredSource } from "./page-source.ts";
import { recordIdsOfParts, taintOfParts, textForModel } from "./page-taint.ts";
import type { RecordSourceServices } from "./read-page-source.ts";
import {
  listedPageOf,
  ownAccountsOf,
  readStoredPage,
} from "./read-stored-page.ts";
import { stagePageUpdate } from "./stage-page-update.ts";
import type { StagePageUpdateServices } from "./stage-page-update.ts";

export const pageNotReadyMessage =
  "The page could not be made or read. Tell the Owner that it did not work.";

export const incompletePageMessage =
  "The page is not stored. op make needs request, name, locale, layout, and sources.";

export const keptSourceInMakeMessage =
  "The page is not stored. A source of the kind kept is only for op change. Declare each source of a new page.";

export const changeNeedsRequestMessage =
  "Nothing changed. op change needs request: all that the page must show after the change.";

export const deletedNext =
  "The page left the list, and its earlier cards open nothing. Say it in one short sentence.";

export const cardComesNext =
  "Code sends the card with the Open button after your reply. Say in one short sentence what the page shows, with no number, no link, and no word about the card itself.";

export const updateComesNext =
  "The page gets this result when the job finishes, and code sends its card. Now finish the job with one short sentence.";

export const fileComesNext =
  "Code sends the file after your reply. Say in one short sentence that the file comes, with no number and no link.";

export const incompleteCopyMessage =
  "No file is made. op copy needs pageId and form.";

type PageWorkServices = ChangePageServices & StagePageUpdateServices;

export interface BillyPagesToolServices
  extends
    Omit<PageWorkServices, "sources">,
    Omit<RecordedToolServices, "eventId"> {
  readonly sources: RecordSourceServices;
  readonly undos: Pick<ChangeUndos["Service"], "record">;
}

const isDeclared = (source: ChangedSource): source is DeclaredSource =>
  source.kind !== "kept";

const contentOf = Effect.fnUntraced(function* contentOf({
  request,
  name,
  locale,
  layout,
  sources,
  servicesLeftOut = [],
}: BillyPagesCall) {
  if (
    request === undefined ||
    name === undefined ||
    locale === undefined ||
    layout === undefined ||
    sources === undefined
  ) {
    return yield* new ToolFailed({ message: incompletePageMessage });
  }
  return sources.every(isDeclared)
    ? ({
        request,
        name,
        locale,
        layout,
        sources,
        servicesLeftOut,
      } satisfies NewPage)
    : yield* new ToolFailed({ message: keptSourceInMakeMessage });
});

export const jobUpdatesOnePageMessage =
  "This job updates one page, so it makes and changes no page. Give the new result with op update.";

export const noPageToUpdateMessage =
  "This job updates no page. Only the Update button on a page starts the job that gives it a new result. Make a new page, or send the card of the page with op send.";

export const noUpdateDataMessage =
  "op update needs data with the new result. The page keeps its old result.";

interface PagesRun {
  readonly eventId: string;
  readonly jobId: string | undefined;
  readonly research: PageResearch | undefined;
  readonly laterWords: LaterWords | undefined;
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
  { eventId, jobId, research, laterWords }: PagesRun
) => {
  const turnOf = ({ nestedCalls, ownerApproval, turnTrust }: WorkCall) => ({
    eventId,
    deadlineAtMillis: nestedCalls?.deadlineAtMillis,
    research,
    ownerWords: laterWords?.text ?? research?.request.goal,
    trustLevel:
      turnTrust?.current() ??
      ownerApproval?.questionTurn.trustLevel ??
      ("untrusted" as const),
    readUntrustedFileText: turnTrust?.gotUntrustedFileText() ?? true,
  });
  const makingWith = (workCall: WorkCall): PageWorkServices => ({
    ...services,
    sources: {
      ...services.sources,
      readService: serviceReadOfTurn(services.mcp, workCall),
    },
  });
  const cardEventIdOf = ({ ownerApproval }: WorkCall) =>
    jobId ?? ownerApproval?.questionTurn.turnEventId ?? eventId;

  const recordUndo =
    ({ toolCallId }: WorkCall) =>
    (inverse: PageInverse) =>
      services.undos
        .record({ eventId, toolCallId, inverse })
        .pipe(Effect.orDie);

  const countReadOf = Effect.fnUntraced(function* countReadOf(
    page: StoredPage,
    { nestedCalls, toolCallId }: WorkCall
  ) {
    const values = yield* services.pages.lastValuesOf(page);
    yield* services.recordReads(
      [page.pageId, ...recordIdsOfParts(values)],
      eventId
    );
    nestedCalls?.readResult({
      toolCallId,
      toolName: billyPagesToolName,
      input: {},
      output: {
        page: textForModel("", taintOfParts([page, ...values])),
        ...ownAccountsOf(page, values),
      },
    });
  });

  const change = Effect.fnUntraced(function* change(
    page: StoredPage,
    { request, name, locale, layout, sources }: BillyPagesCall,
    workCall: WorkCall
  ) {
    if (request === undefined) {
      return yield* new ToolFailed({ message: changeNeedsRequestMessage });
    }
    if (research?.updates !== undefined) {
      return yield* new ToolFailed({ message: jobUpdatesOnePageMessage });
    }
    yield* countReadOf(page, workCall);
    const changed = yield* changePage(
      makingWith(workCall),
      {
        page,
        request,
        ...(name === undefined ? {} : { name }),
        ...(locale === undefined ? {} : { locale }),
        ...(layout === undefined ? {} : { layout }),
        ...(sources === undefined ? {} : { sources }),
      },
      {
        ...turnOf(workCall),
        toolCallId: workCall.toolCallId,
        laterWords,
        recordUndo: (inverse) =>
          recordUndo(workCall)({ _tag: "RestorePageVersion", ...inverse }),
      }
    );
    yield* services.pages.requestCard(page.pageId, cardEventIdOf(workCall));
    return { ...changed, status: "changed", next: cardComesNext };
  });

  const deleteStored = Effect.fnUntraced(function* deleteStored(
    { pageId }: StoredPage,
    workCall: WorkCall
  ) {
    const isDeleted = yield* services.pages.deletePage(pageId, (inverse) =>
      recordUndo(workCall)({ _tag: "RestorePage", ...inverse })
    );
    return isDeleted
      ? { pageId, status: "deleted", next: deletedNext }
      : yield* new ToolFailed({ message: unknownPageMessage });
  });

  const other = Effect.fnUntraced(function* other(
    call: BillyPagesCall,
    op: Exclude<BillyPagesCall["op"], "change" | "delete">,
    workCall: WorkCall
  ) {
    switch (op) {
      case "make": {
        const content = yield* contentOf(call);
        if (research?.updates !== undefined) {
          return yield* new ToolFailed({ message: jobUpdatesOnePageMessage });
        }
        const page = yield* makePage(
          makingWith(workCall),
          content,
          turnOf(workCall)
        );
        const unread = unreadServicesNoteOf(content.servicesLeftOut);
        return {
          ...page,
          status: "stored",
          next: cardComesNext,
          ...(unread === undefined ? {} : { unread }),
        };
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
          yield* pageNamed(services.pages, call),
          eventId
        );
      }
      case "send": {
        const { pageId, version } = yield* pageNamed(services.pages, call);
        yield* services.pages.requestCard(pageId, cardEventIdOf(workCall));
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
        const page = yield* pageNamed(services.pages, call);
        return yield* copyStoredPage(makingWith(workCall), {
          page,
          form,
          eventId,
        });
      }
      default: {
        return op satisfies never;
      }
    }
  });

  return (
    target: PagesTarget,
    workCall: WorkCall
  ): Effect.Effect<JSONValue, unknown> => {
    switch (target.op) {
      case "change": {
        return change(target.page, target.call, workCall);
      }
      case "delete": {
        return deleteStored(target.page, workCall);
      }
      default: {
        return other(target.call, target.otherOp, workCall);
      }
    }
  };
};

interface PagesSurface<Call extends BillyPagesCall> {
  readonly description: string;
  readonly inputSchema: Schema.Codec<Call, unknown>;
}

const billyPagesToolWith = <Call extends BillyPagesCall & JSONValue>(
  services: BillyPagesToolServices,
  run: PagesRun,
  { description, inputSchema }: PagesSurface<Call>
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
        hint: "Make, find, send, change, or delete a page with live values, or give it as a PDF, a picture, or a CSV.",
      },
      description,
      inputSchema,
      callClass: "Read",
      callClassOfInput: (call) => (isChangeOfPage(call) ? "Undoable" : "Read"),
      undoable: isChangeOfPage,
      change: changeWordsOf,
      resolve: (call) =>
        targetOfCall(services.pages, call).pipe(
          Effect.mapError((failure) =>
            failure instanceof ToolFailed
              ? failure
              : new ToolFailed({ message: pageNotReadyMessage })
          )
        ),
      decidingValues: (call) => decidingValuesOf(services.pages, call),
      approvalSummary: summaryOf,
      targetState: targetStateOf,
      targetLabel: targetLabelOf,
      failureMessage: pageNotReadyMessage,
      runsOutsideTransaction: true,
      hasExternalEffectOf: ({ op }) => Effect.succeed(op === "change"),
      work: runCall(services, run),
    }
  );

export const billyPagesTool = (
  services: BillyPagesToolServices,
  run: PagesRun
) =>
  run.research === undefined
    ? billyPagesToolWith(services, run, {
        description: chatPagesDescription,
        inputSchema: ChatPagesInput,
      })
    : billyPagesToolWith(services, run, {
        description: jobPagesDescription,
        inputSchema: JobPagesInput,
      });
