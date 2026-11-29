import { Effect } from "effect";

import { flowToolChangeRoute } from "../../mcp-flow/flow-contract.ts";
import { McpFlowFailed } from "./flow-failed.ts";

export const changeFlowTool = Effect.fnUntraced(function* changeFlowTool({
  workerUrl,
  token,
  ownerId,
  tool,
}: {
  readonly workerUrl: URL;
  readonly token: string;
  readonly ownerId: string;
  readonly tool: string;
}) {
  const status = yield* Effect.promise(async () => {
    const answer = await fetch(new URL(flowToolChangeRoute, workerUrl), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ownerId, tool }),
    });
    return answer.status;
  });
  if (status !== 204) {
    return yield* new McpFlowFailed({
      step: `change ${tool}`,
      detail: `the flow Worker answered ${status}`,
    });
  }
});
