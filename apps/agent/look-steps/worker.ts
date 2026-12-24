import { Schema } from "effect";

import { edge } from "../src/edge/edge.ts";
import { bearerToken, matchesSecret } from "../src/edge/secret.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  CalendarEventRequestSchema,
  calendarEventRoute,
  JobWaitRequestSchema,
  jobWaitRoute,
  nightRoute,
  PlannedJobRequestSchema,
  plannedJobRoute,
  QuietLookRequestSchema,
  quietLookRoute,
  WatchHourRequestSchema,
  watchHourRoute,
} from "./look-contract.ts";
import type { QuietLookReport } from "./look-contract.ts";
import type { LookMcpHub } from "./look-mcp-hub.ts";
import { lookPersonalAgentFor } from "./look-personal-agent.ts";

export { BackgroundJob } from "../src/background-job/background-job-workflow.ts";
export { OwnerComputer } from "../src/browser/owner-computer.ts";
export { LookMcpHub as McpHub } from "./look-mcp-hub.ts";
export { LookPersonalAgent as PersonalAgent } from "./look-personal-agent.ts";

const hubOf = (env: Env, ownerId: string) =>
  env.MCP_HUB.getByName(ownerId) as unknown as DurableObjectStub<LookMcpHub>;

const addCalendarEvent = async (request: Request, env: Env) => {
  const { ownerId, title } = Schema.decodeUnknownSync(
    CalendarEventRequestSchema
  )(await request.json());
  return Response.json(await hubOf(env, ownerId).addCalendarEvent(title));
};

const runLook = async (request: Request, env: Env) => {
  const { ownerId, daysLater } = Schema.decodeUnknownSync(
    QuietLookRequestSchema
  )(await request.json());
  const agent = await lookPersonalAgentFor(env, OwnerIdSchema.make(ownerId));
  const look = await agent.lookAfter(daysLater);
  return Response.json({
    ...look,
    calendarCalls: await hubOf(env, ownerId).calendarCalls(),
  } satisfies QuietLookReport);
};

const runNight = async (request: Request, env: Env) => {
  const { ownerId, daysLater } = Schema.decodeUnknownSync(
    QuietLookRequestSchema
  )(await request.json());
  const agent = await lookPersonalAgentFor(env, OwnerIdSchema.make(ownerId));
  return Response.json(await agent.nightAfter(daysLater));
};

const runWatchHour = async (request: Request, env: Env) => {
  const { ownerId, places } = Schema.decodeUnknownSync(WatchHourRequestSchema)(
    await request.json()
  );
  const agent = await lookPersonalAgentFor(env, OwnerIdSchema.make(ownerId));
  return Response.json(await agent.watchHour(places));
};

const endJobWait = async (request: Request, env: Env) => {
  const { ownerId, withoutInstance } = Schema.decodeUnknownSync(
    JobWaitRequestSchema
  )(await request.json());
  const agent = await lookPersonalAgentFor(env, OwnerIdSchema.make(ownerId));
  return Response.json(await agent.endJobWait(withoutInstance));
};

const runPlannedJob = async (request: Request, env: Env) => {
  const { ownerId } = Schema.decodeUnknownSync(PlannedJobRequestSchema)(
    await request.json()
  );
  const agent = await lookPersonalAgentFor(env, OwnerIdSchema.make(ownerId));
  return Response.json(await agent.runPlannedJob());
};

const lookRoutes = new Map([
  [calendarEventRoute, addCalendarEvent],
  [jobWaitRoute, endJobWait],
  [nightRoute, runNight],
  [plannedJobRoute, runPlannedJob],
  [quietLookRoute, runLook],
  [watchHourRoute, runWatchHour],
]);

export default {
  fetch: (request, env, context) => {
    const route =
      request.method === "POST"
        ? lookRoutes.get(new URL(request.url).pathname)
        : undefined;
    if (route === undefined) {
      return edge.fetch(request, env, context);
    }
    return matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)
      ? route(request, env)
      : new Response("Unauthorized", { status: 401 });
  },
} satisfies ExportedHandler<Env>;
