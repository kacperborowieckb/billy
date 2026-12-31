import { Context, Effect, Option } from "effect";
import { constVoid } from "effect/Function";

import { jobTurnServices } from "../background-job/job-turn-services.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import type {
  ModelCallKind,
  ModelCallState,
} from "../model-calls/model-call-kind.ts";
import { agentToolServices } from "../personal-agent/agent-tool-services.ts";
import type { Burst } from "../personal-agent/burst.ts";
import type { ToolRun } from "../run-tools/tool-declaration.ts";
import { WebSearch } from "../web-search/web-search.ts";

export interface ToolTextState extends Pick<ModelCallState, "behavior"> {
  readonly webSearchIsOn: boolean;
  readonly mcpCatalog: McpCatalog;
}

const readAsText = new Set<string | symbol>(["toJSON", "toString", "valueOf"]);

const unread = <Value>(
  name: string,
  known: Readonly<Record<string, unknown>> = {}
): Value =>
  new Proxy(constVoid, {
    get: (_target, key) => {
      if (typeof key === "string" && Object.hasOwn(known, key)) {
        return known[key];
      }
      if (typeof key === "symbol" || readAsText.has(key)) {
        throw new Error(
          `A tool text reads ${name}, and the Map does not know its value`
        );
      }
      return unread(`${name}.${key}`);
    },
    apply: () => unread(`${name}()`),
  }) as Value;

const isOwnOfEffect = (key: string) => key.startsWith("effect/");

class UnreadServices extends Map<string, unknown> {
  override has(key: string) {
    return super.has(key) || !isOwnOfEffect(key);
  }

  override get(key: string) {
    return isOwnOfEffect(key) ? undefined : (super.get(key) ?? unread(key));
  }
}

const servicesIn = ({ webSearchIsOn, mcpCatalog }: ToolTextState) =>
  Context.makeUnsafe<
    | Effect.Services<typeof agentToolServices>
    | Effect.Services<typeof jobTurnServices>
  >(
    new UnreadServices([
      [WebSearch.key, unread(WebSearch.key, { isOn: webSearchIsOn })],
      [
        McpConnections.key,
        unread(McpConnections.key, {
          catalog: mcpCatalog,
          states: Effect.succeed([]),
          signIns: Effect.succeed(new Map()),
          readIds: Effect.succeed(new Map()),
        }),
      ],
    ])
  );

export const toolRunWithUnreadState = async (
  state: ToolTextState
): Promise<(run: NonNullable<ModelCallKind["run"]>) => ToolRun> => {
  const services = servicesIn(state);
  const [ofAgent, ofJob] = await Promise.all([
    Effect.runPromiseWith(services)(agentToolServices),
    Effect.runPromiseWith(services)(jobTurnServices),
  ]);
  const burst = Option.some<Burst>([unread("OwnerMessage")]);
  return ({ facts, goalFinish }) => ({
    facts,
    goalFinish,
    eventId: "event",
    services: { ...ofAgent, behavior: state.behavior },
    burst,
    answeredBurst: burst,
    jobStep: unread("JobStep"),
    jobWork: { services: ofJob, scope: unread("JobTurnScope") },
    pageResearch: unread("PageResearch"),
    cards: unread("CardServices"),
    workLogRun: unread("WorkLogRun"),
    sendFileToOwner: unread("SendFileToOwner"),
  });
};
