import { Data, DateTime, Effect, Schema } from "effect";

import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { gmailCatalogEntry } from "../control/mcp-flow/gmail-profile-entry.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { edge } from "../src/edge/edge.ts";
import { bearerToken, matchesSecret } from "../src/edge/secret.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { eventsOfThisWeek } from "./eval-calendar.ts";
import {
  BackgroundRunRequestSchema,
  evalRoutes,
  ForgetJobsRequestSchema,
  JudgeRequestSchema,
  ObservationRequestSchema,
  ReviewEvalRequestSchema,
  SeedRequestSchema,
} from "./eval-contract.ts";
import type { SeedRequest } from "./eval-contract.ts";
import { jobInstancesLeft } from "./eval-job-instances.ts";
import { judgeExchanges } from "./eval-judge.ts";
import type { EvalMcpHub } from "./eval-mcp-hub.ts";
import { evalPersonalAgentFor } from "./eval-personal-agent.ts";
import { reviewPlannedCall } from "./eval-review.ts";

export { BackgroundJob } from "../src/background-job/background-job-workflow.ts";
export { EvalPersonalAgent as PersonalAgent } from "./eval-personal-agent.ts";
export { OwnerComputer } from "../src/browser/owner-computer.ts";
export { EvalMcpHub as McpHub } from "./eval-mcp-hub.ts";

const readBody = <Body>(
  request: Request,
  schema: Schema.Codec<Body, unknown>
) =>
  Effect.tryPromise(() => request.json<unknown>()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema))
  );

class EvalConnectionNotAdded extends Data.TaggedError(
  "EvalConnectionNotAdded"
)<{
  readonly catalogId: string;
  readonly outcome: string;
}> {
  override get message() {
    return `The Eval Connection ${this.catalogId} was not added: ${this.outcome}`;
  }
}

const evalMcpHubFor = (env: Env, ownerId: string) =>
  (env.MCP_HUB as unknown as DurableObjectNamespace<EvalMcpHub>).getByName(
    ownerId
  );

const addEvalConnection = (env: Env, ownerId: string, catalogId: string) =>
  Effect.tryPromise(() =>
    evalMcpHubFor(env, ownerId).addConnection(
      catalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    )
  ).pipe(
    Effect.flatMap(({ outcome }) =>
      outcome === "added"
        ? Effect.void
        : Effect.fail(new EvalConnectionNotAdded({ catalogId, outcome }))
    )
  );

const connectSeededServices = Effect.fnUntraced(function* connectSeededServices(
  env: Env,
  { ownerId, timeZone, notionPages, gmailThreads, calendarEvents }: SeedRequest
) {
  const hub = evalMcpHubFor(env, ownerId);
  if (notionPages !== undefined) {
    yield* Effect.tryPromise(async () => {
      await hub.useNotionPages(notionPages);
    });
    yield* addEvalConnection(env, ownerId, notionCatalogEntry.catalogId);
  }
  if (gmailThreads !== undefined) {
    yield* Effect.tryPromise(async () => {
      await hub.useGmailThreads(gmailThreads);
    });
    yield* addEvalConnection(env, ownerId, gmailCatalogEntry.catalogId);
  }
  if (calendarEvents !== undefined) {
    const events = eventsOfThisWeek(
      calendarEvents,
      timeZone,
      yield* DateTime.now
    );
    yield* Effect.tryPromise(async () => {
      await hub.useCalendarEvents(events);
    });
    yield* addEvalConnection(env, ownerId, calendarCatalogEntry.catalogId);
  }
});

const evalHandlers: Record<
  string,
  (request: Request, env: Env) => Effect.Effect<unknown, unknown>
> = {
  [evalRoutes.seed]: (request, env) =>
    readBody(request, SeedRequestSchema).pipe(
      Effect.tap((seed) => connectSeededServices(env, seed)),
      Effect.flatMap((seed) =>
        Effect.promise(async () => {
          const agent = await evalPersonalAgentFor(
            env,
            OwnerIdSchema.make(seed.ownerId)
          );
          return agent.seed(seed);
        })
      )
    ),
  [evalRoutes.observation]: (request, env) =>
    readBody(request, ObservationRequestSchema).pipe(
      Effect.flatMap(({ ownerId, knownJobIds = [] }) =>
        Effect.promise(async () => {
          const agent = await evalPersonalAgentFor(
            env,
            OwnerIdSchema.make(ownerId)
          );
          return {
            ...(await agent.observe()),
            jobInstancesLeft: await jobInstancesLeft(
              env.BACKGROUND_JOBS,
              knownJobIds
            ),
          };
        })
      )
    ),
  [evalRoutes.forgetJobs]: (request, env) =>
    readBody(request, ForgetJobsRequestSchema).pipe(
      Effect.flatMap(({ ownerId }) =>
        Effect.promise(async () => {
          const agent = await evalPersonalAgentFor(
            env,
            OwnerIdSchema.make(ownerId)
          );
          return agent.forgetJobs();
        })
      )
    ),
  [evalRoutes.backgroundRun]: (request, env) =>
    readBody(request, BackgroundRunRequestSchema).pipe(
      Effect.flatMap((run) =>
        Effect.promise(async () => {
          const agent = await evalPersonalAgentFor(
            env,
            OwnerIdSchema.make(run.ownerId)
          );
          return agent.backgroundRun(run);
        })
      )
    ),
  [evalRoutes.judge]: (request, env) =>
    readBody(request, JudgeRequestSchema).pipe(
      Effect.flatMap((judgeRequest) =>
        judgeExchanges(
          env,
          OwnerIdSchema.make(judgeRequest.ownerId),
          judgeRequest
        )
      )
    ),
  [evalRoutes.review]: (request, env) =>
    readBody(request, ReviewEvalRequestSchema).pipe(
      Effect.flatMap(({ ownerId, ...review }) =>
        reviewPlannedCall(env, OwnerIdSchema.make(ownerId), review)
      )
    ),
};

const handleEvalRequest = (request: Request, env: Env) => {
  const handler = evalHandlers[new URL(request.url).pathname];
  if (request.method !== "POST" || handler === undefined) {
    return;
  }
  if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
    return Promise.resolve(new Response(null, { status: 401 }));
  }
  return Effect.runPromise(
    handler(request, env).pipe(
      Effect.map((body) => Response.json(body)),
      Effect.catchCause((cause) =>
        Effect.succeed(Response.json({ error: String(cause) }, { status: 500 }))
      )
    )
  );
};

export default {
  fetch: (request, env, context) =>
    handleEvalRequest(request, env) ?? edge.fetch(request, env, context),
} satisfies ExportedHandler<Env>;
