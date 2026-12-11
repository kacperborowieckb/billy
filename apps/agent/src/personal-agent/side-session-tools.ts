import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { noTools } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";

export type SideSessionToolSet = (
  eventId: string,
  services: OwnerMessageToolServices
) => AgentTools;

export const noSideSessionTools: SideSessionToolSet = () => noTools;

export const sideSessionToolsOf = (
  behavior: BehaviorConfig,
  toolSet: SideSessionToolSet
) =>
  Effect.fnUntraced(function* toolsOfRun(eventId: string) {
    const services = yield* agentToolServices;
    return toolSet(eventId, { ...services, behavior });
  });

export type SideSessionTools = ReturnType<typeof sideSessionToolsOf>;
