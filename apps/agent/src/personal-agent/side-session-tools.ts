import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { RunFacts } from "../run-tools/run-facts.ts";
import { toolsOfRun } from "../run-tools/tools-of-run.ts";
import type { WorkLogSubject } from "../work-log/work-log-values.ts";
import { agentToolServices } from "./agent-tool-services.ts";

export const sideSessionToolsOf = (
  behavior: BehaviorConfig,
  facts: RunFacts,
  subject?: WorkLogSubject
) =>
  Effect.fnUntraced(function* toolsOfSideSession(eventId: string) {
    return toolsOfRun({
      facts,
      eventId,
      services: { ...(yield* agentToolServices), behavior },
      burst: Option.none(),
      answeredBurst: Option.none(),
      workLogRun:
        subject === undefined ? undefined : { subject, runId: eventId },
    });
  });

export type SideSessionTools = ReturnType<typeof sideSessionToolsOf>;
