import { Option } from "effect";

import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import type { RunFacts } from "../run-tools/run-facts.ts";
import { toolsOfRun } from "../run-tools/tools-of-run.ts";
import { pageReaderWithin, webSearchWithin } from "./fitted-reads.ts";
import type { GoalJobOffer } from "./goal-work.ts";

const factsOfKind = {
  research: runFacts.goalResearch,
  draft: runFacts.goalDraft,
} as const satisfies Record<GoalJobOffer["kind"], RunFacts>;

const { steps: _steps, ...readsOfResearch } = runFacts.goalResearch;

const noMessage = { burst: Option.none(), answeredBurst: Option.none() };

export const goalJobReadToolsOf = (
  services: OwnerMessageToolServices,
  eventId: string,
  maxReadBytes: number
) =>
  toolsOfRun({
    ...noMessage,
    facts: readsOfResearch,
    eventId,
    services: {
      ...services,
      webSearch: webSearchWithin(services.webSearch, maxReadBytes),
      pageReader: pageReaderWithin(services.pageReader, maxReadBytes),
    },
  });

const askedForOnly = (tools: AgentTools): AgentTools =>
  Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [
      name,
      { ...tool, endsModelLoop: true as const },
    ])
  );

export const goalJobToolsForModel = (
  services: OwnerMessageToolServices,
  eventId: string,
  { kind, offersWatch }: GoalJobOffer
) =>
  askedForOnly(
    toolsOfRun({
      ...noMessage,
      facts: factsOfKind[kind],
      eventId,
      services,
      offersWatch,
    })
  );
