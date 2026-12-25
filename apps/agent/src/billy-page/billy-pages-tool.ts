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
import { helpWithPagesInput } from "./billy-pages-input-help.ts";
import { ChatPagesInput, JobPagesInput } from "./billy-pages-input.ts";
import type { BillyPagesCall } from "./billy-pages-input.ts";
import {
  cardComesNext,
  cardNotAskedForMessage,
  changeNeedsRequestMessage,
  deletedNext,
  fileComesNext,
  incompleteCopyMessage,
  jobUpdatesOnePageMessage,
  noPageToUpdateMessage,
  noUpdateDataMessage,
  pageNotReadyMessage,
  prepareNeedsRequestMessage,
  prepareNext,
  setDeletedNext,
  updateComesNext,
} from "./billy-pages-messages.ts";
import {
  changeWordsOf,
  decidingValuesOf,
  deletesSeveralPages,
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
import { isCardAskedFor } from "./card-asked-for.ts";
import { changePage, refuseChangeOfNothing } from "./change-page.ts";
import type { ChangePageServices } from "./change-page.ts";
import { contentOfMake } from "./content-of-make.ts";
import { copyCurrentPage } from "./copy-current-page.ts";
import type { CurrentCopyRequest } from "./copy-current-page.ts";
import { factsOfRun } from "./facts-of-run.ts";
import type { LaterWords } from "./later-words.ts";
import { unreadServicesNoteOf } from "./left-out-services.ts";
import { listPages } from "./list-pages.ts";
import { makePage } from "./make-page.ts";
import type { MakePageServices } from "./make-page.ts";
import { serviceReadOfTurn } from "./making-service-reads.ts";
import { cardsWithoutAskLimit } from "./page-list-limits.ts";
import type { PageResearch } from "./page-research.ts";
import { recordIdsOfParts, taintOfParts, textForModel } from "./page-taint.ts";
import type { RecordSourceServices } from "./read-page-source.ts";
import { ownAccountsOf, readStoredPage } from "./read-stored-page.ts";
import { stagePageUpdate } from "./stage-page-update.ts";
import type { StagePageUpdateServices } from "./stage-page-update.ts";

type PageWorkServices = ChangePageServices & StagePageUpdateServices;

export interface BillyPagesToolServices
  extends
    Omit<PageWorkServices, "sources">,
    Omit<RecordedToolServices, "eventId"> {
  readonly sources: RecordSourceServices;
  readonly undos: Pick<ChangeUndos["Service"], "record">;
}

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
  const ownerWordsOfRun = () => laterWords?.text ?? research?.request.goal;
  const { factsFor, factsNotGivenYet } = factsOfRun(services, {
    eventId,
    isJob: research !== undefined,
  });
  const turnOf = (workCall: WorkCall) => ({
    eventId,
    deadlineAtMillis: workCall.nestedCalls?.deadlineAtMillis,
    research,
    factsNotGivenYet: factsNotGivenYet(workCall),
    ownerWords: ownerWordsOfRun(),
    trustLevel:
      workCall.turnTrust?.current() ??
      workCall.ownerApproval?.questionTurn.trustLevel ??
      ("untrusted" as const),
    readUntrustedFileText: workCall.turnTrust?.gotUntrustedFileText() ?? true,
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

  const sendCard = Effect.fnUntraced(function* sendCard(
    page: StoredPage,
    call: BillyPagesCall,
    workCall: WorkCall
  ) {
    const { pageId, version } = page;
    const cardEventId = cardEventIdOf(workCall);
    if (isCardAskedFor(page, call, ownerWordsOfRun())) {
      yield* services.pages.requestCard(pageId, cardEventId);
    } else if (
      !(yield* services.pages.requestCardWithin(
        pageId,
        cardEventId,
        cardsWithoutAskLimit
      ))
    ) {
      const [stored, requested] = yield* Effect.all([
        services.pages.list,
        services.pages.cardRequestsOf(cardEventId),
      ]);
      return yield* new ToolFailed({
        message: cardNotAskedForMessage(stored.length - requested.length),
      });
    }
    return { pageId, version, status: "sent_next", next: cardComesNext };
  });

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
    pages: Extract<PagesTarget, { op: "delete" }>["pages"],
    workCall: WorkCall
  ) {
    const [first, ...more] = pages;
    const isDeleted = yield* services.pages.deletePages(
      [first.pageId, ...more.map(({ pageId }) => pageId)],
      (inverse) => recordUndo(workCall)({ _tag: "RestorePage", ...inverse })
    );
    if (!isDeleted) {
      return yield* new ToolFailed({ message: unknownPageMessage });
    }
    const left = yield* services.pages.list;
    return {
      status: "deleted",
      pagesDeleted: pages.length,
      pagesLeft: left.length,
      next: more.length === 0 ? deletedNext : setDeletedNext,
    };
  });

  const other = Effect.fnUntraced(function* other(
    call: BillyPagesCall,
    op: Exclude<BillyPagesCall["op"], "change" | "delete">,
    workCall: WorkCall
  ) {
    switch (op) {
      case "prepare": {
        if (call.request === undefined) {
          return yield* new ToolFailed({ message: prepareNeedsRequestMessage });
        }
        return {
          facts: yield* factsFor(call.request, workCall),
          next: prepareNext,
        };
      }
      case "make": {
        const content = yield* contentOfMake(call, turnOf(workCall));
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
        return yield* listPages(services.pages, call);
      }
      case "read": {
        return yield* readStoredPage(
          services,
          yield* pageNamed(services.pages, call),
          eventId
        );
      }
      case "send": {
        const page = yield* pageNamed(services.pages, call);
        return yield* sendCard(page, call, workCall);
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
        return deleteStored(target.pages, workCall);
      }
      default: {
        return other(target.call, target.otherOp, workCall);
      }
    }
  };
};

const asPagesFailure = (failure: unknown) =>
  failure instanceof ToolFailed
    ? failure
    : new ToolFailed({ message: pageNotReadyMessage });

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
      helpWithInvalidInput: helpWithPagesInput,
      callClass: "Read",
      callClassOfInput: (call) => (isChangeOfPage(call) ? "Undoable" : "Read"),
      undoable: isChangeOfPage,
      changesSeveralRecords: deletesSeveralPages,
      change: changeWordsOf,
      chosenInputOf: (call) =>
        refuseChangeOfNothing(services.pages, call).pipe(
          Effect.mapError(asPagesFailure),
          Effect.as(call)
        ),
      resolve: (call) =>
        targetOfCall(services.pages, call).pipe(
          Effect.mapError(asPagesFailure)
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
