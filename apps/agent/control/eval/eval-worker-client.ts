import { Effect, Schedule, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import {
  AgentObservationSchema,
  BackgroundRunResponseSchema,
  ConnectResponseSchema,
  evalRoutes,
  ForgetJobsResponseSchema,
  JudgeResultSchema,
  ReviewEvalResultSchema,
  SeedResponseSchema,
  StartResponseSchema,
} from "../../eval/eval-contract.ts";
import type {
  AgentObservation,
  BackgroundRunRequest,
  ConnectRequest,
  ForgetJobsRequest,
  JudgeRequest,
  ReviewEvalRequest,
  SeedRequest,
  StartRequest,
} from "../../eval/eval-contract.ts";
import { EvalWorkerFailed } from "./eval-worker-failed.ts";
import { TurnUnfinished } from "./turn-unfinished.ts";

const observationInterval = "50 millis";

interface JsonPost {
  readonly workerUrl: URL;
  readonly token: string;
  readonly route: string;
  readonly body: unknown;
}

const postJson = ({ workerUrl, token, route, body }: JsonPost) =>
  HttpClient.HttpClient.pipe(
    Effect.flatMap((client) =>
      client.execute(
        HttpClientRequest.post(new URL(route, workerUrl)).pipe(
          HttpClientRequest.bearerToken(token),
          HttpClientRequest.bodyJsonUnsafe(body)
        )
      )
    ),
    Effect.flatMap((response) =>
      response.text.pipe(
        Effect.map((text) => ({ status: response.status, text }))
      )
    ),
    Effect.mapError(
      ({ message }) => new EvalWorkerFailed({ route, detail: message })
    ),
    Effect.provide(FetchHttpClient.layer)
  );

const decodedAnswer =
  <Answer>(route: string, schema: Schema.Codec<Answer, unknown>) =>
  ({ status, text }: { readonly status: number; readonly text: string }) =>
    status === 200
      ? Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text).pipe(
          Effect.mapError(
            ({ message }) => new EvalWorkerFailed({ route, detail: message })
          )
        )
      : Effect.fail(
          new EvalWorkerFailed({ route, detail: `${status} ${text}` })
        );

const jobsAreSettled = ({ backgroundJobs, jobState }: AgentObservation) =>
  jobState.waitingMessages === 0 &&
  backgroundJobs.every(
    ({ status, waitsForOwner }) => status !== "running" || waitsForOwner
  );

export const evalWorkerClient = ({
  workerUrl,
  operatorToken,
  turnTimeoutMillis,
  jobsTimeoutMillis,
}: {
  readonly workerUrl: URL;
  readonly operatorToken: string;
  readonly turnTimeoutMillis: number;
  readonly jobsTimeoutMillis: number;
}) => {
  const post = <Answer>(
    route: string,
    body: unknown,
    schema: Schema.Codec<Answer, unknown>
  ) =>
    postJson({ workerUrl, token: operatorToken, route, body }).pipe(
      Effect.flatMap(decodedAnswer(route, schema))
    );

  const knownJobIds = new Map<string, Set<string>>();

  const knownJobIdsOf = (ownerId: string) => {
    const known = knownJobIds.get(ownerId) ?? new Set<string>();
    knownJobIds.set(ownerId, known);
    return known;
  };

  const observe = (ownerId: string) =>
    post(
      evalRoutes.observation,
      { ownerId, knownJobIds: [...knownJobIdsOf(ownerId)] },
      AgentObservationSchema
    ).pipe(
      Effect.tap(({ backgroundJobs }) =>
        Effect.sync(() => {
          for (const { jobId } of backgroundJobs) {
            knownJobIdsOf(ownerId).add(jobId);
          }
        })
      )
    );

  const timedOut = (
    ownerId: string,
    ownerText: string,
    timeoutMillis: number
  ) =>
    observe(ownerId).pipe(
      Effect.flatMap(({ usage }) =>
        Effect.fail(
          new TurnUnfinished({
            ownerText,
            timeoutMillis,
            usage,
          })
        )
      )
    );

  const observedUntil = (
    ownerId: string,
    ownerText: string,
    {
      until,
      timeoutMillis,
    }: {
      readonly until: (observation: AgentObservation) => boolean;
      readonly timeoutMillis: number;
    }
  ) =>
    observe(ownerId).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(observationInterval),
        until,
      }),
      Effect.timeoutOrElse({
        duration: timeoutMillis,
        orElse: () => timedOut(ownerId, ownerText, timeoutMillis),
      })
    );

  const settled = (ownerId: string, ownerText: string) =>
    observedUntil(ownerId, ownerText, {
      until: ({ pendingEventCount, schedules, watches }) =>
        pendingEventCount === 0 &&
        schedules.every(({ action }) => action !== "FirstLook") &&
        watches.every(({ checkPending }) => !checkPending),
      timeoutMillis: turnTimeoutMillis,
    });

  const runSettled = (ownerId: string, ownerText: string, scheduleId: string) =>
    observedUntil(ownerId, ownerText, {
      until: ({ pendingEventCount, schedules }) =>
        pendingEventCount === 0 &&
        schedules.every((schedule) => schedule.scheduleId !== scheduleId),
      timeoutMillis: turnTimeoutMillis,
    });

  const jobsSettled = (ownerId: string, ownerText: string) =>
    observedUntil(ownerId, ownerText, {
      until: (observation) =>
        observation.pendingEventCount === 0 && jobsAreSettled(observation),
      timeoutMillis: jobsTimeoutMillis,
    });

  return {
    jobsSettled,
    forgetJobs: (request: ForgetJobsRequest) =>
      post(evalRoutes.forgetJobs, request, ForgetJobsResponseSchema),
    seed: (request: SeedRequest) =>
      post(evalRoutes.seed, request, SeedResponseSchema),
    observe,
    settled,
    runSettled,
    backgroundRun: (request: BackgroundRunRequest) =>
      post(evalRoutes.backgroundRun, request, BackgroundRunResponseSchema),
    connect: (request: ConnectRequest) =>
      post(evalRoutes.connect, request, ConnectResponseSchema),
    start: (request: StartRequest) =>
      post(evalRoutes.start, request, StartResponseSchema),
    judge: (request: JudgeRequest) =>
      post(evalRoutes.judge, request, JudgeResultSchema),
    review: (request: ReviewEvalRequest) =>
      post(evalRoutes.review, request, ReviewEvalResultSchema),
  };
};
