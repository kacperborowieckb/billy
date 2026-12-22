import { Effect } from "effect";

import type { OwnerApproval } from "../model-gateway/agent-tool.ts";
import type { McpCallOutput } from "./mcp-call-output.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import {
  nothingSentFailure,
  unknownMailQuestionReason,
} from "./mcp-mail-call.ts";
import { mcpMailCardOf } from "./mcp-mail-offer.ts";
import {
  askOwner,
  sideSessionQuestionNotice,
} from "./mcp-server-question-call.ts";
import { mcpCallClass } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

interface AskedCall {
  readonly eventId: string;
  readonly entry: McpCatalogEntry;
  readonly input: McpCallInput;
  readonly toolCallId: string;
  readonly outcome: Extract<McpCallOutcome, { readonly _tag: "InputRequired" }>;
  readonly expectedFingerprint: string;
  readonly ownerApproval: OwnerApproval | undefined;
  readonly mayAsk: boolean;
}

export const askedOutputOf = Effect.fnUntraced(function* askedOutputOf(
  services: McpToolServices,
  { eventId, input, mayAsk, ...asked }: AskedCall
) {
  if (mcpMailCardOf(services, input) !== undefined) {
    return yield* nothingSentFailure(unknownMailQuestionReason);
  }
  if (!mayAsk) {
    return {
      connection: asked.entry.displayName,
      tool: input.tool,
      status: "asks_owner",
      notice: sideSessionQuestionNotice,
    } satisfies McpCallOutput;
  }
  const { ownerApproval } = asked;
  return yield* askOwner(services, {
    ...asked,
    tool: input.tool,
    callClass: mcpCallClass(services, input),
    questionTurn: ownerApproval?.questionTurn ?? {
      turnEventId: eventId,
      trustLevel: "untrusted",
    },
    round: (ownerApproval?.serverAnswer?.question.round ?? 0) + 1,
  });
});
