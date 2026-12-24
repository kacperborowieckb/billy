import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import nodePath from "node:path";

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
import { Clock, Data, Effect, Schedule, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import type { FakeTelegramMessage } from "./local-fakes.ts";
import { repositoryRoot } from "./workspace.ts";

export class OpenPageFailed extends Data.TaggedError("OpenPageFailed")<{
  readonly step: string;
  readonly detail: string;
}> {
  override get message() {
    return `Open page failed at ${this.step}: ${this.detail}`;
  }
}

interface OpenPageOptions {
  readonly workerUrl: URL;
  readonly botToken: string;
  readonly telegramUserId: number;
  readonly sentMessages: () => readonly FakeTelegramMessage[];
  readonly modelCallCount: () => number;
  readonly out: string | undefined;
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

export const askedWith = (workerUrl: URL, authorization: string) =>
  Effect.fnUntraced(function* askedWithProof(path: string, body: object) {
    const client = yield* HttpClient.HttpClient;
    const response = yield* client.execute(
      HttpClientRequest.post(new URL(path, workerUrl)).pipe(
        HttpClientRequest.setHeader("Authorization", authorization),
        HttpClientRequest.bodyJsonUnsafe(body)
      )
    );
    return { status: response.status, body: yield* response.text };
  });

export const decodedAs =
  <Value>(step: string, schema: Schema.Codec<Value, unknown>) =>
  ({ status, body }: { readonly status: number; readonly body: string }) =>
    Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(body).pipe(
      Effect.mapError(
        () => new OpenPageFailed({ step, detail: `${status} ${body}` })
      )
    );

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

export const callerFolderOf = (out: string) => {
  const folder = nodePath.resolve(process.env["INIT_CWD"] ?? ".", out);
  mkdirSync(folder, { recursive: true });
  return folder;
};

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
  const currentLines = yield* Effect.forEach(names, ([source]) =>
    ask(currentPageSourcePath, {
      pageId,
      version: last.version,
      source,
    }).pipe(
      Effect.flatMap(decodedAs(currentPageSourcePath, CurrentPageSourceSchema)),
      Effect.map((current) => valueLine("Current", source, current.source))
    )
  );
  return [
    `Page card: "${card.text}" with a web_app button "${card.label}" to ${card.url.href}`,
    ...names.map(([name, source]) => valueLine("Last", name, source)),
    ...currentLines,
    ...(yield* refusalLines(options, pageId)),
    ...(yield* chromeLines(options, pageId, loginData)),
    `Model calls that the open made: ${modelCallCount() - modelCallsBefore}`,
    ...(yield* updateLines(ask, last)),
  ];
}, Effect.provide(FetchHttpClient.layer));

export const openPageLinesWhen = (
  openPage: boolean,
  options: OpenPageOptions
) =>
  openPage ? openPageLines(options) : Effect.succeed<readonly string[]>([]);
