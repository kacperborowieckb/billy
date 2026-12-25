import { Array as Arr, Effect, Option, Result } from "effect";

import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { RunTaint } from "../code-mode/script-taint.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { routineTodayOf } from "../routine/routine-today.ts";
import { pagePictureMediaType } from "./billy-page-values.ts";
import type {
  BillyPages,
  PageContent,
  ReadPageVersion,
} from "./billy-pages.ts";
import { drawnOnPhone } from "./draw-page.ts";
import {
  refuseForgottenServices,
  servicesOfPage,
} from "./left-out-services.ts";
import type { ServiceLeftOut, ServicesOfPage } from "./left-out-services.ts";
import { lookOrRefuse, refuseWhenLooksEnded } from "./look-before-storing.ts";
import type { LookServices } from "./look-before-storing.ts";
import { frozenLiveSourceOf } from "./making-service-reads.ts";
import type { NewPageFile } from "./page-files.ts";
import { PageRefused, refused } from "./page-refused.ts";
import { frozenResearchOf, researchValueOf } from "./page-research.ts";
import type { PageResearch } from "./page-research.ts";
import { isDeclaredResearch } from "./page-source.ts";
import type {
  DeclaredResearch,
  DeclaredSource,
  FrozenSource,
  LiveSource,
} from "./page-source.ts";
import { recordIdsOfParts, taintOfParts, textForModel } from "./page-taint.ts";
import type { PageValue } from "./page-value.ts";
import { readPageSource } from "./read-page-source.ts";
import type { PageSourceServices, SourceNotRead } from "./read-page-source.ts";
import { typedNumbersOf } from "./typed-numbers.ts";
import {
  futureDaysTypedIn,
  typedValuesOfScript,
} from "./typed-script-values.ts";

export interface KeptSource extends Pick<FrozenSource, "label" | "name"> {
  readonly kind: "kept";
  readonly source: FrozenSource;
  readonly value: PageValue | undefined;
}

type SourceOfVersion = DeclaredSource | KeptSource;

export interface DeclaredPage extends Omit<PageContent, "sources"> {
  readonly sources: readonly SourceOfVersion[];
  readonly request: string;
  readonly connectedServices?: ServicesOfPage;
  readonly checkServices?: Effect.Effect<void, PageRefused>;
}

export interface MakePageServices extends LookServices {
  readonly mcp: McpToolServices;
  readonly pages: BillyPages["Service"];
  readonly sources: PageSourceServices;
  readonly behavior: LookServices["behavior"] &
    Pick<BehaviorConfig, "maxScriptRunsPerTurn" | "scriptResultMaxBytes">;
}

export interface MakingTurn extends RunTaint {
  readonly changes?: RunTaint;
  readonly eventId: string;
  readonly deadlineAtMillis: number | undefined;
  readonly research: PageResearch | undefined;
  readonly ownerWords: string | undefined;
  readonly factsNotGivenYet?: (request: string) => Effect.Effect<string>;
}

export const repairNowText =
  "Correct all of it and make the page again now, in this Turn. The Owner already asked for the page, so do not reply first and do not ask them if you may try again.";

const notStored = (reason: string) =>
  new ToolFailed({
    message: `The page is not stored, and the Owner gets no card. ${reason} ${repairNowText}`,
  });

const quoted = (texts: readonly string[]) =>
  texts.map((text) => JSON.stringify(text)).join(", ");

export const typedNumbersMessageOf = (numbers: readonly string[]) =>
  `The layout or a label holds ${numbers.length === 1 ? "a number" : "numbers"} that no source gave: ${quoted(numbers)}. A page shows only numbers from its sources. Put each number in a source and refer to it by name, such as {{garden.plantedOn | date}}, or write the text with no digit.`;

const refuseTypedNumbers = Effect.fnUntraced(function* refuseTypedNumbers({
  layout,
  sources,
}: Pick<DeclaredPage, "layout" | "sources">) {
  const numbers = yield* typedNumbersOf(layout, sources);
  if (numbers.length > 0) {
    return yield* refused(typedNumbersMessageOf(numbers));
  }
});

export const typedValuesMessageOf = (name: string, values: readonly string[]) =>
  `The Script of the source ${name} holds facts that you typed into it: ${quoted(values)}. A typed fact stays old when the record changes. Read it from its record with the api, such as from the words of a Note from api.notes. When only the Owner's message holds it, save it in a Note first, and read it from there. Write a label with no digit.`;

const refuseTypedFactsIn = (
  sources: readonly SourceOfVersion[],
  typedFactsOf: (script: string, name: string) => readonly string[]
) =>
  Effect.forEach(
    sources,
    (source) => {
      const typed =
        source.kind !== "kept" && "script" in source
          ? typedFactsOf(source.script, source.name)
          : [];
      return typed.length > 0
        ? Effect.fail(refused(typedValuesMessageOf(source.name, typed)))
        : Effect.void;
    },
    { discard: true }
  );

const refuseFutureDays = Effect.fnUntraced(function* refuseFutureDays(
  { sources: { ownerTimeZone } }: MakePageServices,
  { sources }: Pick<DeclaredPage, "sources">
) {
  const today = yield* routineTodayOf(ownerTimeZone);
  yield* refuseTypedFactsIn(sources, (script) =>
    futureDaysTypedIn(script, today)
  );
});

const refuseReturnedConstants = (
  { sources }: Pick<DeclaredPage, "sources">,
  values: readonly PageValue[]
) =>
  refuseTypedFactsIn(sources, (script, name) =>
    typedValuesOfScript(
      script,
      values.find(({ source }) => source === name)?.data
    )
  );

const refuseAllAtOnce = Effect.fnUntraced(function* refuseAllAtOnce(
  checks: readonly Effect.Effect<void, PageRefused>[]
) {
  const [, refusals] = yield* Effect.partition(checks, (check) => check);
  if (refusals.length > 0) {
    return yield* refused(refusals.map(({ reason }) => reason).join("\n"));
  }
});

const hasScript = (source: SourceOfVersion) =>
  "script" in (source.kind === "kept" ? source.source : source);

const refuseManyScripts = (
  { sources }: Pick<DeclaredPage, "sources">,
  { maxScriptRunsPerTurn }: MakePageServices["behavior"]
) =>
  sources.filter(hasScript).length > maxScriptRunsPerTurn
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
  sources: readonly LiveSource[],
  { eventId }: MakingTurn
) {
  const reads = yield* Effect.forEach(
    sources,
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

interface KeptPicture extends Pick<
  NewPageFile,
  "bytes" | "name" | "purpose" | "sourceEventId" | "trustLevel"
> {
  readonly values: readonly PageValue[];
}

export const keptPictureOf = (
  { pages }: Pick<MakePageServices, "pages">,
  page: ReadPageVersion,
  { values, ...picture }: KeptPicture
) =>
  pages
    .keepFile(page, {
      ...picture,
      kind: "photo",
      mediaType: pagePictureMediaType,
      text: picture.name,
      recordIds: recordIdsOfParts(values),
    })
    .pipe(
      Effect.map(Option.map(({ fileId }) => fileId)),
      Effect.catchCause((cause) =>
        Effect.logError("The picture of a page was not kept", cause).pipe(
          Effect.as(Option.none<string>())
        )
      )
    );

export const pictureSourceIdOf = ({ eventId }: Pick<MakingTurn, "eventId">) =>
  `${eventId}:page:${crypto.randomUUID()}`;

export const researchNeedsJobReason = `Only a Background Job makes a page from what it finds. Call ${startBackgroundJobToolName} now: the job does the research and makes the page.`;

type SourceAtMaking =
  | { readonly source: LiveSource; readonly value?: undefined }
  | { readonly source: FrozenSource; readonly value: PageValue };

const isUnread = (
  atMaking: SourceAtMaking
): atMaking is Extract<SourceAtMaking, { readonly value?: undefined }> =>
  atMaking.value === undefined;

const madeFromResearch = Effect.fnUntraced(function* madeFromResearch(
  { behavior }: MakePageServices,
  declared: DeclaredResearch,
  { research, trustLevel, readUntrustedFileText }: MakingTurn
) {
  if (research === undefined) {
    return yield* refused(researchNeedsJobReason);
  }
  return {
    source: yield* frozenResearchOf(research, declared),
    value: yield* researchValueOf(research, declared, {
      maxBytes: behavior.scriptResultMaxBytes,
      taint: { trustLevel, readUntrustedFileText },
    }),
  } satisfies SourceAtMaking;
});

export const lostResultMessageOf = (name: string) =>
  `The result of ${name} is not there any more. Leave this source out, or let a Background Job find a new result.`;

const atMakingOfKept = ({
  name,
  source,
  value,
}: KeptSource): Effect.Effect<SourceAtMaking, PageRefused> => {
  if (value !== undefined) {
    return Effect.succeed({ source, value });
  }
  return source.kind === "research"
    ? Effect.fail(refused(lostResultMessageOf(name)))
    : Effect.succeed({ source });
};

const atMakingOf = (
  services: MakePageServices,
  source: SourceOfVersion,
  turn: MakingTurn
): Effect.Effect<SourceAtMaking, PageRefused | ToolFailed> => {
  if (source.kind === "kept") {
    return atMakingOfKept(source);
  }
  return isDeclaredResearch(source)
    ? madeFromResearch(services, source, turn)
    : Effect.map(
        frozenLiveSourceOf(services, source, turn.eventId),
        (live) => ({ source: live })
      );
};

export const checkedVersionOf = Effect.fnUntraced(function* checkedVersionOf(
  services: MakePageServices,
  {
    request,
    connectedServices,
    checkServices = Effect.void,
    ...declared
  }: DeclaredPage,
  turn: MakingTurn
) {
  yield* refuseWhenLooksEnded(services, turn);
  yield* refuseAllAtOnce([
    checkServices,
    refuseTypedNumbers(declared),
    refuseFutureDays(services, declared),
    refuseManyScripts(declared, services.behavior),
  ]);
  const frozen = yield* Effect.forEach(declared.sources, (source) =>
    atMakingOf(services, source, turn)
  );
  const content: PageContent = {
    ...declared,
    sources: frozen.map(({ source }) => source),
  };
  const values = [
    ...(yield* firstValuesOf(
      services,
      frozen.filter(isUnread).map(({ source }) => source),
      turn
    )),
    ...frozen.flatMap(({ value }) => (value === undefined ? [] : [value])),
  ];
  yield* refuseReturnedConstants(declared, values);
  const drawn = yield* drawnOnPhone(
    services,
    { content, values },
    turn.eventId
  );
  const picture = yield* lookOrRefuse(
    services,
    { name: content.name, request, connectedServices, values, drawn },
    turn
  );
  return {
    content,
    values,
    picture,
    taint: taintOfParts([
      turn,
      ...(turn.changes === undefined ? [] : [turn.changes]),
      ...values,
    ]),
  };
});

const makeCheckedPage = Effect.fnUntraced(function* makeCheckedPage(
  services: MakePageServices,
  declared: DeclaredPage,
  turn: MakingTurn
) {
  const { content, values, picture, taint } = yield* checkedVersionOf(
    services,
    declared,
    turn
  );
  const page = yield* services.pages.store({
    ...content,
    ...taint,
    sourceEventId: turn.eventId,
    cardEventId: turn.research?.jobId ?? turn.eventId,
    values,
  });
  yield* keptPictureOf(services, page, {
    purpose: "card",
    name: content.name,
    bytes: picture,
    sourceEventId: pictureSourceIdOf(turn),
    trustLevel: taint.trustLevel,
    values,
  });
  const { pageId, version } = page;
  return { pageId, version };
});

export interface NewPage extends DeclaredPage {
  readonly sources: readonly DeclaredSource[];
  readonly servicesLeftOut: readonly ServiceLeftOut[];
}

export const factsForRefusal = (
  { factsNotGivenYet }: MakingTurn,
  request: string
) =>
  factsNotGivenYet === undefined
    ? Effect.succeed("")
    : factsNotGivenYet(request);

const refusedWithFacts = Effect.fnUntraced(function* refusedWithFacts(
  { reason }: PageRefused,
  request: string,
  turn: MakingTurn
) {
  const facts = yield* factsForRefusal(turn, request);
  return yield* notStored(`${reason}\n${facts}`.trim());
});

export const makePage = (
  services: MakePageServices,
  { servicesLeftOut, ...declared }: NewPage,
  turn: MakingTurn
) => {
  const thoughtOf = {
    sources: declared.sources,
    servicesLeftOut,
    readByJob: turn.research?.trust().ownAccountsRead ?? [],
  };
  return makeCheckedPage(
    services,
    {
      ...declared,
      connectedServices: servicesOfPage(services.mcp, thoughtOf),
      checkServices: refuseForgottenServices(services.mcp, thoughtOf),
    },
    turn
  ).pipe(
    Effect.catchIf(
      (failure) => failure instanceof PageRefused,
      (refusal) => refusedWithFacts(refusal, declared.request, turn)
    )
  );
};
