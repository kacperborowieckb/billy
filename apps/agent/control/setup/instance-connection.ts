import {
  Console,
  Data,
  Effect,
  Option,
  Redacted,
  Schedule,
  Schema,
} from "effect";

import { RunningVersionSchema } from "../../src/edge/operator-contract.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { fetchText } from "../cloudflare/cloudflare-request.ts";
import {
  giveWorkerOperatorToken,
  newOperatorToken,
  readOperatorTokenFile,
  saveOperatorTokenFile,
} from "../instance/operator-token.ts";
import type { OperatorInstance } from "../operator-request.ts";
import { SetupFailed } from "./setup-failed.ts";

class WorkerNotReady extends Data.TaggedError("WorkerNotReady")<{
  readonly status: number | undefined;
}> {}

const everyTwoSeconds = (times: number) =>
  Schedule.spaced("2 seconds").pipe(Schedule.upTo({ times }));

export const untilNewAddressAnswers = everyTwoSeconds(90);

export const untilRequestSucceeds = everyTwoSeconds(30);

const decodeRunningVersion = Schema.decodeUnknownOption(
  Schema.fromJsonString(RunningVersionSchema)
);

const askRunningVersion = Effect.fnUntraced(function* askRunningVersion({
  workerUrl,
  token,
}: OperatorInstance) {
  return yield* fetchText(new URL("/operator/running-version", workerUrl), {
    headers: { Authorization: `Bearer ${token}` },
  }).pipe(Effect.mapError(() => new WorkerNotReady({ status: undefined })));
});

const checkWorker = Effect.fnUntraced(function* checkWorker(
  instance: OperatorInstance,
  expected: ReadonlySet<number>
) {
  const { status } = yield* askRunningVersion(instance);
  return expected.has(status) ? status : yield* new WorkerNotReady({ status });
});

const waitForAnswer = (
  instance: OperatorInstance,
  expected: ReadonlySet<number>,
  advice: string
) =>
  checkWorker(instance, expected).pipe(
    Effect.retry(untilNewAddressAnswers),
    Effect.mapError(
      ({ status }) =>
        new SetupFailed({
          message: `The Worker at ${instance.workerUrl} does not answer as Billy (${status ?? "no answer"}). ${advice}`,
        })
    )
  );

const accepted = new Set([200]);

const acceptedOrRefused = new Set([200, 401]);

export const waitUntilWorkerAnswers = (
  instance: OperatorInstance,
  advice: string
) => waitForAnswer(instance, accepted, advice).pipe(Effect.asVoid);

const runsCommit = (text: string, commit: string) =>
  Option.exists(
    decodeRunningVersion(text),
    (running) => running.commit === commit
  );

export const waitUntilCommitRuns = (
  instance: OperatorInstance,
  commit: string,
  failureText: string
) =>
  askRunningVersion(instance).pipe(
    Effect.flatMap(({ status, text }) =>
      runsCommit(text, commit)
        ? Effect.void
        : Effect.fail(new WorkerNotReady({ status }))
    ),
    Effect.retry(untilNewAddressAnswers),
    Effect.mapError(() => new SetupFailed({ message: failureText }))
  );

export interface ExistingWorker {
  readonly api: AccountApi;
  readonly worker: string;
  readonly workerUrl: string;
  readonly folder: string;
  readonly advice: string;
}

const workingTokenOf = Effect.fnUntraced(function* workingTokenOf({
  folder,
  workerUrl,
  advice,
}: ExistingWorker) {
  const saved = yield* readOperatorTokenFile(folder);
  if (Option.isNone(saved)) {
    return Option.none<Redacted.Redacted>();
  }
  const status = yield* waitForAnswer(
    { workerUrl, token: Redacted.value(saved.value) },
    acceptedOrRefused,
    advice
  );
  return status === 401 ? Option.none<Redacted.Redacted>() : saved;
});

const replaceToken = Effect.fnUntraced(function* replaceToken({
  api,
  worker,
  workerUrl,
  folder,
  advice,
}: ExistingWorker) {
  yield* Console.log(
    "This computer has no working Operator token of this Instance, so setup makes a new one. A copy of the old one stops working."
  );
  const token = yield* newOperatorToken;
  yield* saveOperatorTokenFile(folder, token);
  yield* giveWorkerOperatorToken(api, worker, token);
  yield* waitUntilWorkerAnswers(
    { workerUrl, token: Redacted.value(token) },
    advice
  );
  return token;
});

export const connectToExistingWorker = Effect.fnUntraced(
  function* connectToExistingWorker(existing: ExistingWorker) {
    const working = yield* workingTokenOf(existing);
    return Option.isSome(working)
      ? working.value
      : yield* replaceToken(existing);
  }
);
