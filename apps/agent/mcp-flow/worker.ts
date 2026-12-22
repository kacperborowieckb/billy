import { Schema } from "effect";

import { edge } from "../src/edge/edge.ts";
import { bearerToken, matchesSecret } from "../src/edge/secret.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  FlowObservationRequestSchema,
  flowObservationRoute,
  FlowToolChangeRequestSchema,
  flowToolChangeRoute,
} from "./flow-contract.ts";
import type { FlowMcpHub } from "./flow-mcp-hub.ts";
import { flowPersonalAgentFor } from "./flow-personal-agent.ts";

export { BackgroundJob } from "../src/background-job/background-job-workflow.ts";
export { OwnerComputer } from "../src/browser/owner-computer.ts";
export { FlowMcpHub as McpHub } from "./flow-mcp-hub.ts";
export { FlowPersonalAgent as PersonalAgent } from "./flow-personal-agent.ts";

const flowHubOf = (env: Env, ownerId: string) =>
  env.MCP_HUB.getByName(ownerId) as unknown as DurableObjectStub<FlowMcpHub>;

const observe = async (request: Request, env: Env) => {
  const { ownerId } = Schema.decodeUnknownSync(FlowObservationRequestSchema)(
    await request.json()
  );
  const agent = await flowPersonalAgentFor(env, OwnerIdSchema.make(ownerId));
  return Response.json({
    journal: JSON.parse(await agent.journal()),
    serverCalls: JSON.parse(await flowHubOf(env, ownerId).serverCalls()),
    gmailWrites: JSON.parse(await flowHubOf(env, ownerId).gmailWrites()),
    gmailSent: JSON.parse(await flowHubOf(env, ownerId).gmailSent()),
    gmailLabels: JSON.parse(await flowHubOf(env, ownerId).gmailLabels()),
  });
};

const changeTool = async (request: Request, env: Env) => {
  const { ownerId, tool } = Schema.decodeUnknownSync(
    FlowToolChangeRequestSchema
  )(await request.json());
  await flowHubOf(env, ownerId).changeTool(tool);
  return new Response(null, { status: 204 });
};

const flowRoutes = new Map([
  [flowObservationRoute, observe],
  [flowToolChangeRoute, changeTool],
]);

export default {
  fetch: (request, env, context) => {
    const route =
      request.method === "POST"
        ? flowRoutes.get(new URL(request.url).pathname)
        : undefined;
    if (route === undefined) {
      return edge.fetch(request, env, context);
    }
    return matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)
      ? route(request, env)
      : new Response("Unauthorized", { status: 401 });
  },
} satisfies ExportedHandler<Env>;
