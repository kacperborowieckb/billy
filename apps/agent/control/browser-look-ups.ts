import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  Clock,
  Config,
  Console,
  Data,
  Effect,
  Fiber,
  Schedule,
  Schema,
} from "effect";

import {
  LookUpEvidenceSchema,
  lookUpEvidenceRoute,
} from "../browser-trial/look-ups/look-up-contract.ts";
import type { LookUpEvidence } from "../browser-trial/look-ups/look-up-contract.ts";
import type { LookUp } from "../browser-trial/look-ups/look-ups.ts";
import type { AgentObservation } from "../eval/eval-contract.ts";
import { pairedSocket } from "./device-chat.ts";
import { sendText } from "./device-exchange.ts";
import { isPage, newClientMessageId } from "./device-socket-client.ts";
import type { DeviceSocket } from "./device-socket-client.ts";
import { evalWorkerClient } from "./eval/eval-worker-client.ts";
import {
  jobsTimeoutMillis,
  turnTimeoutMillis,
} from "./eval/local-eval-agent.ts";
import { watchedLines } from "./live-view.ts";
import type { PhoneView } from "./live-view.ts";
import { operatorPost } from "./operator-request.ts";
import { addOwner } from "./operator.ts";

const ownerTimeZone = "Europe/Warsaw";
const observationInterval = "3 seconds";
const firstTestTelegramUser = 7_000_000_000;
const testTelegramUsers = 1_000_000_000;
const lastLookOfView = "1 minute";

class LookUpFailed extends Data.TaggedError("LookUpFailed")<{
  readonly detail: string;
}> {
  override get message() {
    return `The look-up gave no evidence: ${this.detail}`;
  }
}

export interface LookUpInstance {
  readonly workerUrl: string;
  readonly token: string;
}

const isSettled = ({
  pendingEventCount,
  backgroundJobs,
  jobState,
}: AgentObservation) =>
  pendingEventCount === 0 &&
  jobState.waitingMessages === 0 &&
  backgroundJobs.every(({ status }) => status !== "running");

const messagesOfBilly = Effect.fnUntraced(function* messagesOfBilly(
  socket: DeviceSocket
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadNewest" });
  const { items } = yield* socket.frameAfter(after, "Page", isPage);
  return items.flatMap((item) => {
    if (item._tag === "BillyText") {
      return [item.text];
    }
    return item._tag === "BillyDocument"
      ? [`[Picture] ${item.caption ?? item.filename}`]
      : [];
  });
});

const evidenceOf = Effect.fnUntraced(function* evidenceOf(
  { workerUrl, token }: LookUpInstance,
  ownerId: string
) {
  const response = yield* operatorPost({
    workerUrl,
    path: lookUpEvidenceRoute,
    token,
    body: { ownerId },
  });
  const text = yield* Effect.promise(() => response.text());
  return response.ok
    ? yield* Schema.decodeUnknownEffect(
        Schema.fromJsonString(LookUpEvidenceSchema)
      )(text)
    : yield* new LookUpFailed({ detail: `${response.status} ${text}` });
});

const costOf = ({ usage }: AgentObservation) =>
  usage.reduce((total, { costUsd }) => total + (costUsd ?? 0), 0);

const saveEvidence = (
  directory: string,
  record: unknown,
  { pictures }: LookUpEvidence
) =>
  Effect.promise(async () => {
    await mkdir(directory, { recursive: true });
    await writeFile(
      path.join(directory, "run.json"),
      JSON.stringify(record, undefined, 2)
    );
    await Promise.all(
      pictures.map(({ bytes }, index) =>
        writeFile(path.join(directory, `picture-${index + 1}.jpg`), bytes)
      )
    );
  });

const watchFirstJob = Effect.fnUntraced(function* watchFirstJob(
  observe: Effect.Effect<AgentObservation, unknown>,
  job: Omit<Parameters<typeof watchedLines>[0], "botToken" | "jobId">
) {
  const botToken = yield* Config.String("TELEGRAM_BOT_TOKEN");
  const { backgroundJobs } = yield* observe.pipe(
    Effect.repeat({
      schedule: Schedule.spaced(observationInterval),
      until: (observation) => observation.backgroundJobs.length > 0,
    })
  );
  return yield* Effect.promise((over) =>
    watchedLines(
      { ...job, botToken, jobId: backgroundJobs[0]?.jobId ?? "" },
      over
    )
  );
});

interface LookUpRecord {
  readonly directory: string;
  readonly view: PhoneView | undefined;
}

export const runLookUp = Effect.fnUntraced(function* runLookUp(
  instance: LookUpInstance,
  { name, request }: LookUp,
  { directory, view }: LookUpRecord
) {
  const client = evalWorkerClient({
    workerUrl: new URL(instance.workerUrl),
    operatorToken: instance.token,
    turnTimeoutMillis,
    jobsTimeoutMillis,
  });
  const telegramUserId =
    firstTestTelegramUser + Math.floor(Math.random() * testTelegramUsers);
  const { ownerId } = yield* addOwner({
    ...instance,
    telegramUserId: view === undefined ? undefined : telegramUserId,
  });
  yield* client.seed({
    ownerId,
    conversationId: name,
    timeZone: ownerTimeZone,
    quietHoursAwayFromNow: true,
    notes: [],
    profile: [],
    schedules: [],
    trackers: [],
    files: [],
  });
  const { socket } = yield* pairedSocket({ ...instance, ownerId });
  const startedAt = yield* Clock.currentTimeMillis;
  yield* sendText(socket, {
    clientMessageId: yield* newClientMessageId,
    text: request,
  });
  const watching = yield* Effect.forkScoped(
    view === undefined
      ? Effect.succeed<readonly string[]>([])
      : watchFirstJob(client.observe(ownerId), {
          ...view,
          workerUrl: instance.workerUrl,
          telegramUserId,
        })
  );
  const observation = yield* client.observe(ownerId).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(observationInterval),
      until: isSettled,
    }),
    Effect.timeout(jobsTimeoutMillis)
  );
  const seconds = Math.round(
    ((yield* Clock.currentTimeMillis) - startedAt) / 1000
  );
  const evidence = yield* evidenceOf(instance, ownerId);
  const messages = yield* messagesOfBilly(socket);
  const viewLines = yield* Fiber.join(watching).pipe(
    Effect.timeoutOrElse({
      duration: lastLookOfView,
      orElse: () => Effect.succeed(["The live view did not end."]),
    })
  );
  const costUsd = costOf(observation);
  yield* saveEvidence(
    directory,
    {
      name,
      request,
      ownerId,
      startedAt: new Date(startedAt).toISOString(),
      seconds,
      costUsd,
      messages,
      view: viewLines,
      jobs: observation.backgroundJobs,
      toolCalls: observation.toolCalls,
      usage: observation.usage,
      moves: evidence.moves,
    },
    evidence
  );
  yield* Console.log(
    [
      `${name}: ${seconds} s, ${costUsd.toFixed(4)} USD, ${evidence.moves.length} moves, ${evidence.pictures.length} pictures -> ${directory}`,
      ...messages.map((message) => `  Billy: ${message}`),
      ...viewLines,
    ].join("\n")
  );
  return costUsd;
}, Effect.scoped);
