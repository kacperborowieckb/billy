import { pageBodyDocument } from "@repo/billy-page";
import type { PageProblem } from "@repo/billy-page/drawing";
import { Array as Arr, Effect, Option, Result } from "effect";

import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { RunTaint } from "../code-mode/script-taint.ts";
import type { Files } from "../file/files.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import { browserRunCostUsdOf } from "../page-read/page-read-outcome.ts";
import type { BillyPages, PageContent } from "./billy-pages.ts";
import { frozenLiveSourceOf } from "./making-service-reads.ts";
import { pageDrawingOf } from "./page-drawing-of.ts";
import type { DrawnPage, PagePictures } from "./page-pictures.ts";
import { PageRefused, refused } from "./page-refused.ts";
import { frozenResearchOf, researchValueOf } from "./page-research.ts";
import type { PageResearch } from "./page-research.ts";
import { isDeclaredResearch, isResearch } from "./page-source.ts";
import type {
  DeclaredResearch,
  DeclaredSource,
  FrozenSource,
} from "./page-source.ts";
import { recordIdsOfParts, taintOfParts, textForModel } from "./page-taint.ts";
import type { PageVersion } from "./page-update.ts";
import type { PageValue } from "./page-value.ts";
import { readPageSource } from "./read-page-source.ts";
import type { PageSourceServices, SourceNotRead } from "./read-page-source.ts";
import { withPicturesOfResearch } from "./research-pictures.ts";
import { typedNumbersOf } from "./typed-numbers.ts";

export interface DeclaredPage extends Omit<PageContent, "sources"> {
  readonly sources: readonly DeclaredSource[];
}

export interface MakePageServices {
  readonly mcp: McpToolServices;
  readonly pages: BillyPages["Service"];
  readonly files: Pick<Files["Service"], "byId" | "bytesOf">;
  readonly pictures: PagePictures["Service"];
  readonly sources: PageSourceServices;
  readonly recordToolCost: RecordToolCost;
  readonly recordReads: (
    recordIds: readonly string[],
    eventId: string
  ) => Effect.Effect<void>;
  readonly behavior: Pick<
    BehaviorConfig,
    | "browserRunHourCostUsd"
    | "maxScriptRunsPerTurn"
    | "pageReadTimeoutMillis"
    | "scriptResultMaxBytes"
  >;
}

export interface MakingTurn extends RunTaint {
  readonly eventId: string;
  readonly toolCallId: string;
  readonly research: PageResearch | undefined;
}

const notStored = (reason: string) =>
  new ToolFailed({
    message: `The page is not stored, and the Owner gets no card. ${reason} Correct it and make the page again.`,
  });

const quoted = (texts: readonly string[]) =>
  texts.map((text) => JSON.stringify(text)).join(", ");

export const typedNumbersMessageOf = (numbers: readonly string[]) =>
  `The layout or a label holds ${numbers.length === 1 ? "a number" : "numbers"} that no source gave: ${quoted(numbers)}. A page shows only numbers from its sources. Put each number in a source and refer to it by name, such as {{race.day | date}}, or write the text with no digit.`;

const refuseTypedNumbers = Effect.fnUntraced(function* refuseTypedNumbers({
  layout,
  sources,
}: DeclaredPage) {
  const numbers = yield* typedNumbersOf(layout, sources);
  if (numbers.length > 0) {
    return yield* refused(typedNumbersMessageOf(numbers));
  }
});

const refuseManyScripts = (
  { sources }: DeclaredPage,
  { maxScriptRunsPerTurn }: MakePageServices["behavior"]
) =>
  sources.filter((source) => "script" in source).length > maxScriptRunsPerTurn
    ? Effect.fail(
        refused(
          `A page has at most ${maxScriptRunsPerTurn} sources with a Script. Return more values from one Script.`
        )
      )
    : Effect.void;

interface NamedFailure {
  readonly name: string;
  readonly read: SourceNotRead;
}

const failureLineOf = ({ name, read }: NamedFailure) =>
  textForModel(`Source ${name}: ${read.detail}`, read);

const firstValuesOf = Effect.fnUntraced(function* firstValuesOf(
  services: MakePageServices,
  { sources }: PageContent,
  { eventId }: MakingTurn
) {
  const reads = yield* Effect.forEach(
    sources.filter((source) => !isResearch(source)),
    (source) =>
      Effect.map(
        readPageSource(services.sources, source, eventId),
        (read): Result.Result<PageValue, NamedFailure> =>
          read._tag === "Read"
            ? Result.succeed({
                source: source.name,
                data: read.data,
                readAt: read.readAt,
                trustLevel: read.trustLevel,
                readUntrustedFileText: read.readUntrustedFileText,
                recordIds: read.recordIds,
                ownAccounts: [],
              })
            : Result.fail({ name: source.name, read })
      ),
    { concurrency: "unbounded" }
  );
  const [values, failures] = Arr.separate(reads);
  if (failures.length > 0) {
    yield* services.recordReads(
      recordIdsOfParts(failures.map(({ read }) => read)),
      eventId
    );
    return yield* refused(failures.map(failureLineOf).join("\n"));
  }
  return values;
});

const problemWords: Readonly<Record<PageProblem["kind"], string>> = {
  unknown_value: "no source gives the value",
  wrong_type: "the value has the wrong type for its place",
  unknown_part: "the kit has no such part",
  missing_name: "the part needs a label or an alt",
};

export interface ReadPage {
  readonly content: PageContent;
  readonly values: readonly PageValue[];
}

const refuseLayoutProblems = Effect.fnUntraced(function* refuseLayoutProblems(
  services: MakePageServices,
  { problems, values }: Pick<ReadPage, "values"> & Pick<DrawnPage, "problems">,
  eventId: string
) {
  if (problems.length === 0) {
    return;
  }
  yield* services.recordReads(recordIdsOfParts(values), eventId);
  const found = problems
    .map(({ kind, at }) => `${problemWords[kind]} (${JSON.stringify(at)})`)
    .join("; ");
  return yield* refused(
    `The layout has problems: ${textForModel(found, taintOfParts(values))}.`
  );
});

export const drawnPicture = Effect.fnUntraced(function* drawnPicture(
  services: MakePageServices,
  { content, values }: ReadPage,
  eventId: string
) {
  const document = pageBodyDocument(
    pageDrawingOf(
      content,
      yield* withPicturesOfResearch(services.files, content.sources, values),
      yield* services.sources.ownerTimeZone
    )
  );
  const drawn = yield* services.pictures
    .draw({
      document,
      timeoutMillis: services.behavior.pageReadTimeoutMillis,
    })
    .pipe(Effect.result);
  const { browserMillis } = Result.isSuccess(drawn)
    ? drawn.success
    : drawn.failure;
  if (browserMillis > 0) {
    yield* services.recordToolCost({
      task: "page_picture",
      eventId,
      costUsd: browserRunCostUsdOf(browserMillis, services.behavior),
    });
  }
  if (Result.isFailure(drawn)) {
    yield* Effect.logWarning("The picture of a page was not drawn", {
      reason: drawn.failure.reason,
    });
    return;
  }
  yield* refuseLayoutProblems(
    services,
    { problems: drawn.success.problems, values },
    eventId
  );
  return drawn.success.picture;
});

interface KeptPicture extends Pick<
  Parameters<BillyPages["Service"]["keepPicture"]>[0],
  "bytes" | "name" | "purpose" | "sourceEventId" | "trustLevel"
> {
  readonly values: readonly PageValue[];
}

export const keptPictureOf = (
  { pages }: Pick<MakePageServices, "pages">,
  page: PageVersion,
  { values, ...picture }: KeptPicture
) =>
  pages
    .keepPicture({
      ...page,
      ...picture,
      recordIds: recordIdsOfParts(values),
    })
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The picture of a page was not kept", cause).pipe(
          Effect.as(Option.none<string>())
        )
      )
    );

export const pictureSourceIdOf = ({
  eventId,
  toolCallId,
}: Pick<MakingTurn, "eventId" | "toolCallId">) =>
  `${eventId}:page:${toolCallId}`;

export const researchNeedsJobReason = `Only a Background Job makes a page from what it finds. Call ${startBackgroundJobToolName} now: the job does the research and makes the page.`;

interface SourceAtMaking {
  readonly source: FrozenSource;
  readonly values: readonly PageValue[];
}

const madeFromResearch = Effect.fnUntraced(function* madeFromResearch(
  { behavior }: MakePageServices,
  declared: DeclaredResearch,
  { research, ...taint }: MakingTurn
) {
  if (research === undefined) {
    return yield* refused(researchNeedsJobReason);
  }
  return {
    source: frozenResearchOf(research, declared),
    values: [
      yield* researchValueOf(research, declared, {
        maxBytes: behavior.scriptResultMaxBytes,
        taint,
      }),
    ],
  } satisfies SourceAtMaking;
});

const makeCheckedPage = Effect.fnUntraced(function* makeCheckedPage(
  services: MakePageServices,
  declared: DeclaredPage,
  turn: MakingTurn
) {
  yield* refuseTypedNumbers(declared);
  yield* refuseManyScripts(declared, services.behavior);
  const frozen = yield* Effect.forEach(
    declared.sources,
    (source): Effect.Effect<SourceAtMaking, PageRefused | ToolFailed> =>
      isDeclaredResearch(source)
        ? madeFromResearch(services, source, turn)
        : Effect.map(
            frozenLiveSourceOf(services, source, turn.eventId),
            (live) => ({ source: live, values: [] })
          )
  );
  const content: PageContent = {
    ...declared,
    sources: frozen.map(({ source }) => source),
  };
  const values = [
    ...(yield* firstValuesOf(services, content, turn)),
    ...frozen.flatMap(({ values: found }) => found),
  ];
  const picture = yield* drawnPicture(
    services,
    { content, values },
    turn.eventId
  );
  const taint = taintOfParts([turn, ...values]);
  const page = yield* services.pages.store({
    ...content,
    ...taint,
    sourceEventId: turn.eventId,
    cardEventId: turn.research?.jobId ?? turn.eventId,
    values,
  });
  if (picture !== undefined) {
    yield* keptPictureOf(services, page, {
      purpose: "card",
      name: content.name,
      bytes: picture,
      sourceEventId: pictureSourceIdOf(turn),
      trustLevel: taint.trustLevel,
      values,
    });
  }
  return page;
});

export const makePage = (
  services: MakePageServices,
  declared: DeclaredPage,
  turn: MakingTurn
) =>
  makeCheckedPage(services, declared, turn).pipe(
    Effect.mapError((failure) =>
      failure instanceof PageRefused ? notStored(failure.reason) : failure
    )
  );
