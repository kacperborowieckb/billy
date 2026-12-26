import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { cardTools } from "./card-tools.ts";
import {
  conversationTools,
  historyTools,
  ownerTools,
  proposalTools,
  undoTools,
  watchTools,
} from "./chat-tools.ts";
import { jobControlTools, longWorkTools, stepTools } from "./job-tools.ts";
import { serviceTools, webTools } from "./outside-tools.ts";
import { pageTools } from "./page-tools.ts";
import {
  fileTools,
  noteTools,
  routineTools,
  scheduleTools,
  scriptTools,
} from "./record-tools.ts";
import { runFacts } from "./run-facts.ts";
import type { RunFacts } from "./run-facts.ts";
import type { ToolDeclaration, ToolRun } from "./tool-declaration.ts";
import { missingReasonOf } from "./tool-facts.ts";
import { workLogTools } from "./work-log-tools.ts";

export const everyTool: readonly ToolDeclaration[] = [
  ...noteTools,
  ...fileTools,
  ...ownerTools,
  ...scheduleTools,
  ...routineTools,
  ...undoTools,
  ...serviceTools,
  ...webTools,
  ...proposalTools,
  ...conversationTools,
  ...scriptTools,
  ...pageTools,
  ...watchTools,
  ...historyTools,
  ...workLogTools,
  ...jobControlTools,
  ...longWorkTools,
  ...stepTools,
  ...cardTools,
];

const permittedIn = (
  run: RunFacts,
  declarations: readonly ToolDeclaration[]
): readonly ToolDeclaration[] => {
  const permitted = new Map<string, ToolDeclaration>();
  for (const declaration of declarations) {
    if (
      !permitted.has(declaration.name) &&
      missingReasonOf(declaration.facts, run) === undefined
    ) {
      permitted.set(declaration.name, declaration);
    }
  }
  return [...permitted.values()];
};

export const toolsOfRun = (
  run: ToolRun,
  declarations: readonly ToolDeclaration[] = everyTool
): AgentTools => {
  const beside = {
    names: () => new Set(Object.keys(tools)),
    offerable: () =>
      toolsOfRun(
        { ...run, facts: runFacts.afterTap },
        declarations.filter(({ offerable }) => offerable === true)
      ),
  };
  const tools: AgentTools = Object.fromEntries(
    permittedIn(run.facts, declarations).flatMap(({ name, make }) => {
      const tool = make(run, beside);
      return tool === undefined ? [] : [[name, tool]];
    })
  );
  return tools;
};
