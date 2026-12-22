import { Schema } from "effect";

import {
  evalRoutes,
  ObservationRequestSchema,
  SeedRequestSchema,
} from "../../eval/eval-contract.ts";
import { edge } from "../../src/edge/edge.ts";
import { bearerToken, matchesSecret } from "../../src/edge/secret.ts";
import { OwnerIdSchema } from "../../src/owner-id.ts";
import {
  LookUpEvidenceRequestSchema,
  lookUpEvidenceRoute,
  LookUpEvidenceSchema,
} from "./look-up-contract.ts";
import { lookUpPersonalAgentFor } from "./look-up-personal-agent.ts";

export { BackgroundJob } from "../../src/background-job/background-job-workflow.ts";
export { OwnerComputer } from "../../src/browser/owner-computer.ts";
export { McpHub } from "../../src/mcp/mcp-hub.ts";
export { LookUpPersonalAgent as PersonalAgent } from "./look-up-personal-agent.ts";

type Handler = (body: unknown, env: Env) => Promise<unknown>;

const agentOf = (env: Env, ownerId: string) =>
  lookUpPersonalAgentFor(env, OwnerIdSchema.make(ownerId));

const lookUpRoutes: Readonly<Record<string, Handler>> = {
  [evalRoutes.seed]: async (body, env) => {
    const seed = Schema.decodeUnknownSync(SeedRequestSchema)(body);
    const agent = await agentOf(env, seed.ownerId);
    return agent.seed(seed);
  },
  [evalRoutes.observation]: async (body, env) => {
    const { ownerId } = Schema.decodeUnknownSync(ObservationRequestSchema)(
      body
    );
    const agent = await agentOf(env, ownerId);
    return { ...(await agent.observe()), jobInstancesLeft: 0 };
  },
  [lookUpEvidenceRoute]: async (body, env) => {
    const { ownerId } = Schema.decodeUnknownSync(LookUpEvidenceRequestSchema)(
      body
    );
    const agent = await agentOf(env, ownerId);
    return Schema.encodeSync(LookUpEvidenceSchema)(await agent.evidence());
  },
};

const answer = async (handler: Handler, request: Request, env: Env) => {
  if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    return Response.json(await handler(await request.json(), env));
  } catch (error) {
    return new Response(String(error), { status: 500 });
  }
};

export default {
  fetch: (request, env, context) => {
    const handler =
      request.method === "POST"
        ? lookUpRoutes[new URL(request.url).pathname]
        : undefined;
    return handler === undefined
      ? edge.fetch(request, env, context)
      : answer(handler, request, env);
  },
  scheduled: edge.scheduled,
} satisfies ExportedHandler<Env>;
