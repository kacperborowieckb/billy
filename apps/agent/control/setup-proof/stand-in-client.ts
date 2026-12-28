import { Effect, Option, Schema } from "effect";

import { untilNewAddressAnswers } from "../setup/instance-connection.ts";
import { StandInNotReached, retryOnNetworkFailure } from "./network-retry.ts";

const serverErrorStatus = 500;

const answerTimeoutMillis = 30_000;

const hostOf = (url: string) =>
  URL.canParse(url) ? new URL(url).host : "The address";

interface Answer {
  readonly status: number;
  readonly text: string;
}

export const askOverNetwork = (url: string, init: RequestInit) =>
  Effect.tryPromise({
    try: async (): Promise<Answer> => {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(answerTimeoutMillis),
      });
      if (response.status >= serverErrorStatus) {
        throw new Error("The server failed");
      }
      return { status: response.status, text: await response.text() };
    },
    catch: () =>
      new StandInNotReached({
        message: `${hostOf(url)} did not answer.`,
      }),
  }).pipe(retryOnNetworkFailure);

const consecutiveAnswers = 3;

const readyCheckPath = "/telegram/bot0:ready/getWebhookInfo";

const answersWell = (url: string) =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(`${url}${readyCheckPath}`, {
        signal: AbortSignal.timeout(answerTimeoutMillis),
      });
      if (response.status !== 200) {
        throw new Error(`The status is ${response.status}`);
      }
    },
    catch: (failure) =>
      new StandInNotReached({
        message: `${hostOf(url)} did not answer with 200 in time. ${String(failure)}`,
      }),
  }).pipe(Effect.retry(untilNewAddressAnswers));

export const waitUntilAddressAnswers = Effect.fnUntraced(
  function* waitUntilAddressAnswers(url: string) {
    for (let answer = 1; answer <= consecutiveAnswers; answer += 1) {
      yield* answersWell(url);
      yield* Effect.sleep("1 second");
    }
  }
);

const HookSchema = Schema.Struct({
  url: Schema.String,
  secret: Schema.optionalKey(Schema.String),
});

const ButtonSchema = Schema.Struct({
  text: Schema.String,
  callback_data: Schema.String,
});

const EntrySchema = Schema.Struct({
  n: Schema.Number,
  bot: Schema.optionalKey(Schema.String),
  method: Schema.optionalKey(Schema.String),
  body: Schema.optionalKey(
    Schema.Struct({
      reply_markup: Schema.optionalKey(
        Schema.Struct({
          inline_keyboard: Schema.Array(Schema.Array(ButtonSchema)),
        })
      ),
    })
  ),
});

const sendingMethods: ReadonlySet<string> = new Set([
  "sendMessage",
  "editMessageText",
  "sendPhoto",
]);

const LogSchema = Schema.Array(Schema.Unknown);

const noAnswerShape = (what: string) =>
  new StandInNotReached({ message: `The stand-in gave no readable ${what}.` });

export interface StandInAddress {
  readonly url: string;
  readonly key: string;
}

export const standInClientOf = ({ url, key }: StandInAddress) => {
  const readJson = <A>(
    path: string,
    schema: Schema.Codec<A, unknown>,
    what: string
  ) =>
    askOverNetwork(`${url}${path}`, { headers: { "x-key": key } }).pipe(
      Effect.flatMap(({ text }) =>
        Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text)
      ),
      Effect.mapError(() => noAnswerShape(what))
    );
  const entries = readJson("/log", LogSchema, "log").pipe(
    Effect.map((items) =>
      items.flatMap((item) =>
        Option.toArray(Schema.decodeUnknownOption(EntrySchema)(item))
      )
    )
  );
  return {
    hookOf: (bot: string) =>
      readJson(`/hook?bot=${bot}`, HookSchema, "webhook"),
    lastEntryNumber: entries.pipe(
      Effect.map((all) => Math.max(0, ...all.map(({ n }) => n)))
    ),
    sentAfter: (bot: string, after: number) =>
      entries.pipe(
        Effect.map((all) =>
          all
            .filter(
              (entry) =>
                entry.bot === bot &&
                entry.n > after &&
                sendingMethods.has(entry.method ?? "")
            )
            .map((entry) => ({
              n: entry.n,
              button: entry.body?.reply_markup?.inline_keyboard[0]?.[0],
            }))
        )
      ),
  };
};

export type StandInClient = ReturnType<typeof standInClientOf>;
