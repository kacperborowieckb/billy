import { DateTime, Effect, Option, Schema } from "effect";

import { defaultBehaviorConfig } from "../behavior/behavior-config.ts";
import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import { Directory } from "../directory/directory.ts";
import { OwnerIdSchema } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import {
  AddMcpConnectionRequestSchema,
  AddOwnerRequestSchema,
  DeliveryOfOwnerMessageRequestSchema,
  ListFailedTurnsRequestSchema,
  QueryMissCountsRequestSchema,
  ReadCostLimitsRequestSchema,
  SetCostLimitRequestSchema,
  ListNewestTracesRequestSchema,
  ReadTraceRequestSchema,
} from "./operator-contract.ts";
import type { AddOwnerResponse } from "./operator-contract.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

const json = (status: number, body: unknown) => Response.json(body, { status });

const decodeAddOwnerRequest = Schema.decodeUnknownEffect(
  AddOwnerRequestSchema,
  { onExcessProperty: "error" }
);

export const handleAddOwner = (request: Request, env: Env) =>
  Effect.gen(function* handleAddOwnerEffect() {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(decodeAddOwnerRequest),
      Effect.option
    );
    if (body._tag === "None") {
      return json(400, {
        error:
          "Send a JSON body with a positive integer telegramUserId, or an empty JSON object for an Owner with no Telegram.",
      });
    }
    const directory = yield* Directory;
    const channelIdentity = Option.map(
      Option.fromUndefinedOr(body.value.telegramUserId),
      telegramIdentity
    );
    return yield* directory.addOwner(channelIdentity).pipe(
      Effect.flatMap((ownerId) =>
        directory.registrationState.pipe(
          Effect.map((registration) =>
            json(201, {
              ownerId,
              channelIdentity: Option.getOrNull(channelIdentity),
              registration,
            } satisfies AddOwnerResponse)
          )
        )
      ),
      Effect.catchTag("ChannelIdentityTaken", (taken) =>
        Effect.succeed(
          json(409, {
            error: `${taken.channelIdentity} already belongs to an Owner.`,
          })
        )
      )
    );
  });

export const handleAddMcpConnection = (request: Request, env: Env) =>
  Effect.gen(function* handleAddMcpConnectionEffect() {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(AddMcpConnectionRequestSchema)),
      Effect.option
    );
    if (body._tag === "None") {
      return json(400, {
        error: "Send a JSON body with an ownerId and a catalogId.",
      });
    }
    const answer = yield* Effect.tryPromise(() =>
      env.MCP_HUB.getByName(body.value.ownerId).addConnection(
        body.value.catalogId,
        defaultBehaviorConfig.mcpConnectTimeoutMillis
      )
    ).pipe(Effect.option);
    if (answer._tag === "None") {
      return json(502, { error: "The MCP Hub did not answer." });
    }
    const { outcome } = answer.value;
    switch (outcome) {
      case "added": {
        return json(201, { catalogId: body.value.catalogId });
      }
      case "unknown_catalog_entry": {
        return json(404, { error: "The MCP Catalog has no such entry." });
      }
      case "failed": {
        return json(502, { error: "The MCP server did not connect." });
      }
      default: {
        return outcome satisfies never;
      }
    }
  });

export const handleRefreshMcpConnection = (request: Request, env: Env) =>
  Effect.gen(function* handleRefreshMcpConnectionEffect() {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(AddMcpConnectionRequestSchema)),
      Effect.option
    );
    if (body._tag === "None") {
      return json(400, {
        error: "Send a JSON body with an ownerId and a catalogId.",
      });
    }
    const { ownerId, catalogId } = body.value;
    const hub = env.MCP_HUB.getByName(ownerId);
    const answer = yield* Effect.tryPromise(async () => ({
      refreshed: await hub.refreshToolCatalog(
        catalogId,
        defaultBehaviorConfig.mcpConnectTimeoutMillis
      ),
      lastError: await hub.lastError(catalogId),
    })).pipe(Effect.option);
    if (answer._tag === "None") {
      return json(502, { error: "The MCP Hub did not answer." });
    }
    const { outcome } = answer.value.refreshed;
    const report = { outcome, lastError: answer.value.lastError ?? null };
    if (outcome !== "refreshed") {
      return json(200, report);
    }
    const tools = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(
        env.PERSONAL_AGENT,
        OwnerIdSchema.make(ownerId)
      );
      return await agent.mcpToolDefinitions(catalogId);
    }).pipe(Effect.option);
    return tools._tag === "None"
      ? json(502, { error: "The Personal Agent did not answer." })
      : json(200, { ...report, tools: tools.value });
  });

export const handleListFailedTurns = Effect.fnUntraced(
  function* handleListFailedTurns(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const query = yield* Schema.decodeUnknownEffect(
      ListFailedTurnsRequestSchema
    )(Object.fromEntries(new URL(request.url).searchParams)).pipe(
      Effect.option
    );
    if (query._tag === "None") {
      return json(400, {
        error:
          "Send the query ownerId, and since as an ISO 8601 time when you set it.",
      });
    }
    const ownerId = OwnerIdSchema.make(query.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return json(404, { error: "The Directory has no such Owner." });
    }
    const answer = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using reports = await agent.operatorReports();
      return await reports.failedTurns(
        query.value.since === undefined
          ? undefined
          : DateTime.formatIso(query.value.since)
      );
    }).pipe(
      Effect.tapError(() => Effect.logError("The failed Turns were not read")),
      Effect.option
    );
    return answer._tag === "None"
      ? json(502, { error: "The Personal Agent did not answer." })
      : json(200, answer.value);
  }
);

export const handleReadQueryMisses = Effect.fnUntraced(
  function* handleReadQueryMisses(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const query = yield* Schema.decodeUnknownEffect(
      QueryMissCountsRequestSchema
    )(Object.fromEntries(new URL(request.url).searchParams)).pipe(
      Effect.option
    );
    if (query._tag === "None") {
      return json(400, { error: "Send the query ownerId." });
    }
    const ownerId = OwnerIdSchema.make(query.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return json(404, { error: "The Directory has no such Owner." });
    }
    const answer = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using reports = await agent.operatorReports();
      return await reports.queryMissCounts();
    }).pipe(
      Effect.tapError(() => Effect.logError("The query misses were not read")),
      Effect.option
    );
    return answer._tag === "None"
      ? json(502, { error: "The Personal Agent did not answer." })
      : json(200, answer.value);
  }
);

export const handleReadTrace = Effect.fnUntraced(function* handleReadTrace(
  request: Request,
  env: Env
) {
  if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
    return new Response(null, { status: 401 });
  }
  const query = yield* Schema.decodeUnknownEffect(ReadTraceRequestSchema)(
    Object.fromEntries(new URL(request.url).searchParams)
  ).pipe(Effect.option);
  if (query._tag === "None") {
    return json(400, {
      error: "Send the query ownerId, and trace as a positive Trace id.",
    });
  }
  const ownerId = OwnerIdSchema.make(query.value.ownerId);
  const directory = yield* Directory;
  if (!(yield* directory.hasOwner(ownerId))) {
    return json(404, { error: "The Directory has no such Owner." });
  }
  const answer = yield* Effect.tryPromise(async () => {
    const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    using reports = await agent.operatorReports();
    return await reports.traceSkeleton(query.value.trace);
  }).pipe(
    Effect.tapError(() => Effect.logError("The Trace was not read")),
    Effect.option
  );
  if (answer._tag === "None") {
    return json(502, { error: "The Personal Agent did not answer." });
  }
  return answer.value === null
    ? json(404, { error: "The Owner has no Trace with this id." })
    : json(200, answer.value);
});

export const handleListNewestTraces = Effect.fnUntraced(
  function* handleListNewestTraces(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const query = yield* Schema.decodeUnknownEffect(
      ListNewestTracesRequestSchema
    )(Object.fromEntries(new URL(request.url).searchParams)).pipe(
      Effect.option
    );
    if (
      query._tag === "None" ||
      (query.value.since === undefined && query.value.last === undefined)
    ) {
      return json(400, {
        error:
          "Send the query ownerId, and since as an ISO 8601 time, last as a positive count, or both.",
      });
    }
    const ownerId = OwnerIdSchema.make(query.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return json(404, { error: "The Directory has no such Owner." });
    }
    const answer = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using reports = await agent.operatorReports();
      return await reports.newestTraces(
        query.value.since === undefined
          ? undefined
          : DateTime.formatIso(query.value.since),
        query.value.last
      );
    }).pipe(
      Effect.tapError(() => Effect.logError("The newest Traces were not read")),
      Effect.option
    );
    return answer._tag === "None"
      ? json(502, { error: "The Personal Agent did not answer." })
      : json(200, answer.value);
  }
);

export const handleReadDelivery = Effect.fnUntraced(
  function* handleReadDelivery(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const query = yield* Schema.decodeUnknownEffect(
      DeliveryOfOwnerMessageRequestSchema
    )(Object.fromEntries(new URL(request.url).searchParams)).pipe(
      Effect.option
    );
    if (query._tag === "None") {
      return json(400, {
        error: "Send the query ownerId and message (a Channel message id).",
      });
    }
    const ownerId = OwnerIdSchema.make(query.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return json(404, { error: "The Directory has no such Owner." });
    }
    const answer = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      return await agent.deliveryOfOwnerMessage(query.value.message);
    }).pipe(
      Effect.tapError(() => Effect.logError("The Delivery was not read")),
      Effect.option
    );
    if (answer._tag === "None") {
      return json(502, { error: "The Personal Agent did not answer." });
    }
    return answer.value === null
      ? json(404, { error: "The Owner has no message with this id." })
      : json(200, answer.value);
  }
);

export const handleReadCostLimits = Effect.fnUntraced(
  function* handleReadCostLimits(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const query = yield* Schema.decodeUnknownEffect(
      ReadCostLimitsRequestSchema
    )(Object.fromEntries(new URL(request.url).searchParams)).pipe(
      Effect.option
    );
    if (query._tag === "None") {
      return json(400, { error: "Send the query ownerId." });
    }
    const ownerId = OwnerIdSchema.make(query.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return json(404, { error: "The Directory has no such Owner." });
    }
    const answer = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      return await agent.costLimits();
    }).pipe(
      Effect.tapError(() => Effect.logError("The cost limits were not read")),
      Effect.option
    );
    return answer._tag === "None"
      ? json(502, { error: "The Personal Agent did not answer." })
      : json(200, answer.value);
  }
);

export const handleSetCostLimit = Effect.fnUntraced(
  function* handleSetCostLimit(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(SetCostLimitRequestSchema)),
      Effect.option
    );
    if (body._tag === "None") {
      return json(400, {
        error:
          "Send a JSON body with an ownerId, a window (daily or monthly), and a limit: a USD number of 0 or more, unlimited, or null for the default.",
      });
    }
    const ownerId = OwnerIdSchema.make(body.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return json(404, { error: "The Directory has no such Owner." });
    }
    const answer = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      return await agent.setCostLimit(body.value.window, body.value.limit);
    }).pipe(
      Effect.tapError(() => Effect.logError("The cost limit was not set")),
      Effect.option
    );
    return answer._tag === "None"
      ? json(502, { error: "The Personal Agent did not answer." })
      : json(200, answer.value);
  }
);
