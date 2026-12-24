import { spawnSync } from "node:child_process";

import {
  changedTelegramLogin,
  loginOfAnotherAccount,
  oldTelegramLogin,
  telegramLaunchFields,
  validTelegramLogin,
} from "@repo/billy-page/bench/telegram-login";
import {
  CurrentPageSourceSchema,
  currentPageSourcePath,
  LastPageValuesSchema,
  lastPageValuesPath,
  openPagePath,
  pageIdParameter,
  UpdatePageAnswerSchema,
  updatePagePath,
} from "@repo/contracts/billy-page";
import type { LastPageValues, PageSource } from "@repo/contracts/billy-page";
import { Clock, Effect, Schedule } from "effect";
import { FetchHttpClient } from "effect/http";

import { askInTelegramLines, wordsAboutPageLines } from "./ask-about-page.ts";
import type { SayAboutPage } from "./ask-about-page.ts";
import type { FakeTelegramDocument } from "./fake-telegram-buttons.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import {
  askedWith,
  callerFolderOf,
  decodedAs,
  OpenPageFailed,
} from "./page-ask.ts";
import { shareLines } from "./share-page.ts";
import { repositoryRoot } from "./workspace.ts";

interface OpenPageOptions {
  readonly workerUrl: URL;
  readonly botToken: string;
  readonly telegramUserId: number;
  readonly sentMessages: () => readonly FakeTelegramMessage[];
  readonly modelCallCount: () => number;
  readonly out: string | undefined;
  readonly share: boolean;
  readonly documentsInChat: () => readonly FakeTelegramDocument[];
  readonly wordsAboutPage?: {
    readonly texts: readonly string[] | undefined;
    readonly say: SayAboutPage;
  };
}

const cardWait = { schedule: Schedule.spaced("100 millis"), times: 100 };

const newestCard = (sentMessages: OpenPageOptions["sentMessages"]) =>
  Effect.suspend(() => {
    const card = sentMessages().findLast(({ buttons = [] }) =>
      buttons.some(({ web_app }) => web_app !== undefined)
    );
    const button = card?.buttons?.find(({ web_app }) => web_app !== undefined);
    return card === undefined || button?.web_app === undefined
      ? Effect.fail(
          new OpenPageFailed({
            step: "the card",
            detail: "no message with a web_app button was sent",
          })
        )
      : Effect.succeed({
          text: card.text,
          label: button.text,
          url: new URL(button.web_app.url),
        });
  }).pipe(Effect.retry(cardWait));

export const valueLine = (when: string, name: string, source: PageSource) =>
  `${when} value of ${name}: ${JSON.stringify(source.data)}, read at ${source.readAt}${source.problem === undefined ? "" : `, problem: ${source.problem}`}`;

const updateWait = { schedule: Schedule.spaced("200 millis"), times: 150 };

const updateStateText = ({ update }: Pick<LastPageValues, "update">) =>
  update === undefined
    ? "no Update"
    : `${update.status}${update.problem === undefined ? "" : `, ${update.problem}`}`;

const linesWithUpdate = (when: string, last: LastPageValues) => [
  ...Object.entries(last.drawing.sources).map(([name, source]) =>
    valueLine(when, name, source)
  ),
  `${when} state of Update: ${updateStateText(last)}`,
];

export const updateLines = Effect.fnUntraced(function* updateLines(
  ask: ReturnType<typeof askedWith>,
  { pageId, update }: LastPageValues
) {
  if (update === undefined) {
    return [];
  }
  const lastValues = ask(lastPageValuesPath, { pageId }).pipe(
    Effect.flatMap(decodedAs(lastPageValuesPath, LastPageValuesSchema))
  );
  const tap = ask(updatePagePath, { pageId }).pipe(
    Effect.flatMap(decodedAs(updatePagePath, UpdatePageAnswerSchema))
  );
  const taps = yield* Effect.all([tap, tap], { concurrency: "unbounded" });
  const during = yield* lastValues;
  const after = yield* lastValues.pipe(
    Effect.filterOrFail(
      (last) => last.update?.status === "ready",
      () =>
        new OpenPageFailed({
          step: "the Update",
          detail: "the job did not end in 30 seconds",
        })
    ),
    Effect.retry(updateWait)
  );
  return [
    ...taps.map(
      (answer, index) => `Update tap ${index + 1}: ${updateStateText(answer)}`
    ),
    ...linesWithUpdate("After the taps:", during),
    ...linesWithUpdate("After the job:", after),
  ];
});

const refusalLines = Effect.fnUntraced(function* refusalLines(
  { workerUrl, botToken, telegramUserId }: OpenPageOptions,
  pageId: string
) {
  const login = {
    telegramUserId,
    botToken,
    signedAt: new Date(yield* Clock.currentTimeMillis),
  };
  const refused = {
    "old login data": () => oldTelegramLogin(login),
    "changed login data": () => changedTelegramLogin(login, telegramUserId + 1),
    "the login data of another account": () => loginOfAnotherAccount(login),
  };
  return yield* Effect.forEach(
    Object.entries(refused),
    Effect.fnUntraced(function* refusalLine([name, loginData]) {
      const answer = yield* askedWith(
        workerUrl,
        `tma ${yield* Effect.promise(loginData)}`
      )(lastPageValuesPath, { pageId });
      return answer.status === 401
        ? `POST ${lastPageValuesPath} with ${name}: ${answer.status} ${answer.body}`
        : yield* new OpenPageFailed({
            step: name,
            detail: `expected 401, got ${answer.status}`,
          });
    })
  );
});

export const pageInChrome = Effect.fnUntraced(function* pageInChrome(
  page: string,
  folder: string,
  surface: "app" | "telegram"
) {
  const bench = spawnSync(
    process.execPath,
    [
      "packages/billy-page/bench/main.ts",
      page,
      "--surface",
      surface,
      "--out",
      folder,
    ],
    { cwd: repositoryRoot, encoding: "utf-8" }
  );
  return bench.status === 0
    ? `The page in Google Chrome: ${bench.stdout.trim()}`
    : yield* new OpenPageFailed({
        step: "Google Chrome",
        detail: bench.stderr,
      });
});

const chromeLines = Effect.fnUntraced(function* chromeLines(
  { workerUrl, out }: OpenPageOptions,
  pageId: string,
  loginData: string
) {
  if (out === undefined) {
    return [];
  }
  const address = new URL(
    `${openPagePath}?${pageIdParameter}=${pageId}#${telegramLaunchFields(loginData)}`,
    workerUrl
  );
  return [yield* pageInChrome(address.href, callerFolderOf(out), "telegram")];
});

const askedAndSaidLines = Effect.fnUntraced(function* askedAndSaidLines(
  ask: ReturnType<typeof askedWith>,
  pageId: string,
  { wordsAboutPage, sentMessages }: OpenPageOptions
) {
  if (
    wordsAboutPage?.texts === undefined ||
    wordsAboutPage.texts.length === 0
  ) {
    return [];
  }
  const { texts, say } = wordsAboutPage;
  return [
    ...(yield* askInTelegramLines(ask, pageId, sentMessages)),
    ...(yield* wordsAboutPageLines(ask, pageId, { texts, say })),
  ];
});

export const openPageLines = Effect.fnUntraced(function* openPageLines(
  options: OpenPageOptions
) {
  const { workerUrl, botToken, telegramUserId, modelCallCount } = options;
  const card = yield* newestCard(options.sentMessages);
  const pageId = card.url.searchParams.get(pageIdParameter) ?? "";
  const modelCallsBefore = modelCallCount();
  const loginData = yield* Effect.promise(() =>
    validTelegramLogin({ telegramUserId, botToken, signedAt: new Date() })
  );
  const ask = askedWith(workerUrl, `tma ${loginData}`);
  const last = yield* ask(lastPageValuesPath, { pageId }).pipe(
    Effect.flatMap(decodedAs(lastPageValuesPath, LastPageValuesSchema))
  );
  const names = Object.entries(last.drawing.sources);
  const current = yield* Effect.forEach(names, ([source]) =>
    ask(currentPageSourcePath, {
      pageId,
      version: last.version,
      source,
    }).pipe(
      Effect.flatMap(decodedAs(currentPageSourcePath, CurrentPageSourceSchema)),
      Effect.map((answer) => [source, answer.source] as const)
    )
  );
  const shown = {
    ...last,
    drawing: { ...last.drawing, sources: Object.fromEntries(current) },
  };
  return [
    `Page card: "${card.text}" with a web_app button "${card.label}" to ${card.url.href}`,
    ...names.map(([name, source]) => valueLine("Last", name, source)),
    ...current.map(([name, source]) => valueLine("Current", name, source)),
    ...(options.share
      ? yield* shareLines({
          ask,
          shown,
          documentsInChat: options.documentsInChat,
          out: options.out,
        })
      : []),
    ...(yield* refusalLines(options, pageId)),
    ...(yield* chromeLines(options, pageId, loginData)),
    `Model calls that the open made: ${modelCallCount() - modelCallsBefore}`,
    ...(yield* updateLines(ask, last)),
    ...(yield* askedAndSaidLines(ask, pageId, options)),
  ];
}, Effect.provide(FetchHttpClient.layer));

export const openPageLinesWhen = (
  openPage: boolean,
  options: OpenPageOptions
) =>
  openPage ? openPageLines(options) : Effect.succeed<readonly string[]>([]);
