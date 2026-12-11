import { Data, Effect, Schema } from "effect";

import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { edge } from "../src/edge/edge.ts";
import { bearerToken, matchesSecret } from "../src/edge/secret.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  BackgroundRunRequestSchema,
  evalRoutes,
  ForgetJobsRequestSchema,
  JudgeRequestSchema,
  ObservationRequestSchema,
  ReviewEvalRequestSchema,
  SeedRequestSchema,
} from "./eval-contract.ts";
import type { SeedNotionPage } from "./eval-contract.ts";
import { jobInstancesLeft } from "./eval-job-instances.ts";
import { judgeExchanges } from "./eval-judge.ts";
import type { EvalMcpHub } from "./eval-mcp-hub.ts";
import { evalPersonalAgentFor } from "./eval-personal-agent.ts";
import { reviewPlannedCall } from "./eval-review.ts";

export { BackgroundJob } from "../src/background-job/background-job-workflow.ts";
export { EvalPersonalAgent as PersonalAgent } from "./eval-personal-agent.ts";
export { EvalMcpHub as McpHub } from "./eval-mcp-hub.ts";
export { SourceSnapshot } from "../src/code-mode/source-snapshot.ts";

const readBody = <Body>(
  request: Request,
  schema: Schema.Codec<Body, unknown>
) =>
  Effect.tryPromise(() => request.json<unknown>()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema))
  );

class NotionNotConnected extends Data.TaggedError("NotionNotConnected")<{
  readonly outcome: string;
}> {
  override get message() {
    return `The Eval Notion Connection was not added: ${this.outcome}`;
  }
}

const connectEvalNotion = (
  env: Env,
  ownerId: string,
  pages: readonly SeedNotionPage[]
) =>
  Effect.tryPromise(async () => {
    const hub = (
      env.MCP_HUB as unknown as DurableObjectNamespace<EvalMcpHub>
    ).getByName(ownerId);
    await hub.useNotionPages(pages);
    return hub.addConnection(
      notionCatalogEntry.catalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
  }).pipe(
    Effect.flatMap(({ outcome }) =>
      outcome === "added"
        ? Effect.void
        : Effect.fail(new NotionNotConnected({ outcome }))
    )
  );

const evalHandlers: Record<
  string,
  (request: Request, env: Env) => Effect.Effect<unknown, unknown>
> = {
  [evalRoutes.seed]: (request, env) =>
    readBody(request, SeedRequestSchema).pipe(
      Effect.tap(({ ownerId, notionPages }) =>
        notionPages === undefined
          ? Effect.void
          : connectEvalNotion(env, ownerId, notionPages)
      ),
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
