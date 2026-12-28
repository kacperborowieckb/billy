import { Data, DateTime, Effect, Schema } from "effect";

import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { gmailCatalogEntry } from "../control/mcp-flow/gmail-profile-entry.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { letsGoLabel } from "../src/channels/telegram/owner-link-texts.ts";
import { telegramChannelName } from "../src/channels/telegram/telegram-channel.ts";
import { edge } from "../src/edge/edge.ts";
import { bearerToken, matchesSecret } from "../src/edge/secret.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { eventsOfThisWeek } from "./eval-calendar.ts";
import {
  BackgroundRunRequestSchema,
  connectableServices,
  ConnectRequestSchema,
  evalRoutes,
  ForgetJobsRequestSchema,
  JudgeRequestSchema,
  ObservationRequestSchema,
  ReviewEvalRequestSchema,
  SeedRequestSchema,
  StartRequestSchema,
} from "./eval-contract.ts";
import type {
  ConnectableService,
  ConnectRequest,
  ConnectResponse,
  SeedCalendarEvent,
  SeedGmailThreads,
  SeedNotionPage,
  SeedRequest,
  StartRequest,
  StartResponse,
} from "./eval-contract.ts";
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

const catalogIdOf: Readonly<Record<ConnectableService, string>> = {
  notion: notionCatalogEntry.catalogId,
  gmail: gmailCatalogEntry.catalogId,
  calendar: calendarCatalogEntry.catalogId,
};

interface ServiceContents {
  readonly timeZone: string | undefined;
  readonly notionPages?: readonly SeedNotionPage[] | undefined;
  readonly gmailThreads?: SeedGmailThreads | undefined;
  readonly calendarEvents?: readonly SeedCalendarEvent[] | undefined;
}

const fillServices = Effect.fnUntraced(function* fillServices(
  env: Env,
  ownerId: string,
  { timeZone, notionPages, gmailThreads, calendarEvents }: ServiceContents
) {
  const hub = evalMcpHubFor(env, ownerId);
  const now = yield* DateTime.now;
  yield* Effect.tryPromise(async () => {
    if (notionPages !== undefined) {
      await hub.useNotionPages(notionPages);
    }
    if (gmailThreads !== undefined) {
      await hub.useGmailThreads(gmailThreads);
    }
    if (calendarEvents !== undefined) {
      await hub.useCalendarEvents(
        eventsOfThisWeek(calendarEvents, timeZone, now)
      );
    }
  });
});

const connectSeededServices = Effect.fnUntraced(function* connectSeededServices(
  env: Env,
  seed: SeedRequest
) {
  yield* fillServices(env, seed.ownerId, { ...seed, timeZone: seed.timeZone });
  const seeded = {
    notion: seed.notionPages,
    gmail: seed.gmailThreads,
    calendar: seed.calendarEvents,
  };
  yield* Effect.forEach(
    connectableServices.filter((service) => seeded[service] !== undefined),
    (service) => addEvalConnection(env, seed.ownerId, catalogIdOf[service]),
    { discard: true }
  );
});

const emptyContentsOf = {
  notion: { notionPages: [] },
  gmail: { gmailThreads: [] },
  calendar: { calendarEvents: [] },
} satisfies Record<ConnectableService, Partial<ServiceContents>>;

const connectDuringCase = Effect.fnUntraced(function* connectDuringCase(
  env: Env,
  { ownerId, connect }: ConnectRequest
) {
  const agent = yield* Effect.tryPromise(() =>
    evalPersonalAgentFor(env, OwnerIdSchema.make(ownerId))
  );
  const { ownerSetup } = yield* Effect.tryPromise(() => agent.observe());
  yield* fillServices(env, ownerId, {
    ...("read" in connect ? emptyContentsOf[connect.service] : connect),
    timeZone: ownerSetup.timeZone ?? undefined,
  });
  const hub = evalMcpHubFor(env, ownerId);
  const catalogId = catalogIdOf[connect.service];
  const outcome = yield* Effect.tryPromise(async () => {
    await hub.setReadsFail(
      catalogId,
      "read" in connect && connect.read === "fails"
    );
    return await hub.connectAfterOwnerConsent(catalogId);
  });
  if (outcome !== "connected") {
    return yield* new EvalConnectionNotAdded({ catalogId, outcome });
  }
  return { catalogId } satisfies ConnectResponse;
});

const startFirstChat = Effect.fnUntraced(function* startFirstChat(
  env: Env,
  { ownerId, conversationId, channelMessageId, timeZone }: StartRequest
) {
  const sentAt = DateTime.formatIso(yield* DateTime.now);
  return yield* Effect.tryPromise(async (): Promise<StartResponse> => {
    const agent = await evalPersonalAgentFor(env, OwnerIdSchema.make(ownerId));
    if (timeZone !== undefined) {
      using timeZones = await agent.timeZones();
      await timeZones.guess(timeZone);
    }
    await agent.receive({
      _tag: "OwnerMessage",
      channel: telegramChannelName,
      channelUpdateId: `claim:${ownerId}`,
      conversationId,
      channelMessageId,
      text: letsGoLabel,
      sentAt,
    });
    return { started: true };
  });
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
  [evalRoutes.connect]: (request, env) =>
    readBody(request, ConnectRequestSchema).pipe(
      Effect.flatMap((connection) => connectDuringCase(env, connection))
    ),
  [evalRoutes.start]: (request, env) =>
    readBody(request, StartRequestSchema).pipe(
      Effect.flatMap((start) => startFirstChat(env, start))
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
