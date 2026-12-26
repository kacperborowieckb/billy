import { Clock, Console, Effect, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";

import { openAccount } from "../cloudflare/open-account.ts";
import type { createFakeCloudflare } from "../fake-cloudflare/fake-cloudflare.ts";
import { deleteInstance } from "./delete-instance.ts";

type FakeCloudflare = ReturnType<typeof createFakeCloudflare>;

interface SentRequest {
  readonly url: string;
  readonly method: string;
  readonly body: string;
}

export interface FakeWorkerAnswer {
  readonly status: number;
  readonly body: unknown;
}

const operatorTokenIn = (sent: readonly SentRequest[]) => {
  const secret = sent.findLast(({ url }) => url.endsWith("/secrets"));
  return secret === undefined
    ? undefined
    : (JSON.parse(secret.body) as { readonly text: string }).text;
};

const answerOfWorker = (
  request: Request,
  sent: readonly SentRequest[],
  { status, body }: FakeWorkerAnswer
) =>
  request.headers.get("Authorization") === `Bearer ${operatorTokenIn(sent)}`
    ? Response.json(body, { status })
    : new Response(null, { status: 401 });

const withoutWaits = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Clock.clockWith((clock) =>
    Effect.provideService(effect, Clock.Clock, {
      currentTimeMillisUnsafe: () => clock.currentTimeMillisUnsafe(),
      currentTimeMillis: clock.currentTimeMillis,
      currentTimeNanosUnsafe: () => clock.currentTimeNanosUnsafe(),
      currentTimeNanos: clock.currentTimeNanos,
      monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: clock.monotonicTimeNanos,
      sleep: () => Effect.void,
    })
  );

export const deleteInFakeAccount = async ({
  cloudflare,
  instance,
  folder,
  typedName = instance,
  accountName = "Home",
  workerAnswer = { status: 200, body: { webhook: "removed" } },
  callsWithOldToken = 0,
}: {
  readonly cloudflare: FakeCloudflare;
  readonly instance: string;
  readonly folder: string;
  readonly typedName?: string;
  readonly accountName?: string;
  readonly workerAnswer?: FakeWorkerAnswer;
  readonly callsWithOldToken?: number;
}) => {
  const lines: string[] = [];
  const sent: SentRequest[] = [];
  const workerCalls: string[] = [];
  let changesBeforeName: readonly string[] = [];

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    sent.push({
      url: request.url,
      method: request.method,
      body: await request.clone().text(),
    });
    if (new URL(request.url).hostname.endsWith(".workers.dev")) {
      workerCalls.push(`${request.method} ${request.url}`);
      if (workerCalls.length <= callsWithOldToken) {
        return new Response(null, { status: 401 });
      }
      return answerOfWorker(request, sent, workerAnswer);
    }
    return await cloudflare.fetch(request);
  };

  const isDeleted = await Effect.runPromise(
    Effect.gen(function* deleteInFakeAccountEffect() {
      const api = yield* openAccount(
        Effect.succeed(Redacted.make(cloudflare.token)),
        (accounts) =>
          Effect.fromNullishOr(
            accounts.find(({ name }) => name === accountName)
          )
      );
      return yield* deleteInstance({
        api,
        instance,
        folder,
        askForName: () =>
          Effect.sync(() => {
            changesBeforeName = [...cloudflare.changes];
            return typedName;
          }),
      });
    }).pipe(
      withoutWaits,
      Effect.provideService(FetchHttpClient.Fetch, fetch),
      Effect.provideService(Console.Console, {
        ...globalThis.console,
        log: (...texts: readonly unknown[]) => {
          lines.push(texts.join(" "));
        },
      })
    )
  );
  return {
    isDeleted,
    output: lines.join("\n"),
    sent,
    workerCalls,
    changesBeforeName,
    operatorToken: operatorTokenIn(sent),
  };
};
