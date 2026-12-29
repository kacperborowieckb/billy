import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import { joinedTool } from "../model-gateway/joined-tool.ts";
import { backgroundJobsTool } from "./background-jobs-tool.ts";
import { cardTools } from "./card-tools.ts";
import { changesTool } from "./changes-tool.ts";
import {
  conversationTools,
  ownerTools,
  proposalTools,
  watchTools,
} from "./chat-tools.ts";
import { connectionsTool } from "./connections-tool.ts";
import { devicesTool } from "./devices-tool.ts";
import { filesTool } from "./files-tool.ts";
import { goalsTool } from "./goals-tool.ts";
import { grantsTool } from "./grants-tool.ts";
import { jobControlTools, longWorkTools, stepTools } from "./job-tools.ts";
import { notesTool } from "./notes-tool.ts";
import { serviceTools, webTools } from "./outside-tools.ts";
import { pageTools } from "./page-tools.ts";
import { scriptTools } from "./record-tools.ts";
import { routinesTool } from "./routines-tool.ts";
import { runFacts } from "./run-facts.ts";
import type { RunFacts } from "./run-facts.ts";
import { schedulesTool } from "./schedules-tool.ts";
import { isJoined, waysOf } from "./tool-declaration.ts";
import type {
  DeclaredTool,
  JoinedToolDeclaration,
  ToolRun,
  ToolsBesideThis,
} from "./tool-declaration.ts";
import { missingReasonOf } from "./tool-facts.ts";
import type { ToolFacts } from "./tool-facts.ts";
import { workLogTool } from "./work-log-tool.ts";

export const everyTool: readonly DeclaredTool[] = [
  notesTool,
  filesTool,
  ...ownerTools,
  schedulesTool,
  routinesTool,
  changesTool,
  ...serviceTools,
  connectionsTool,
  devicesTool,
  ...webTools,
  ...proposalTools,
  ...conversationTools,
  ...scriptTools,
  ...pageTools,
  ...watchTools,
  goalsTool,
  grantsTool,
  workLogTool,
  ...jobControlTools,
  backgroundJobsTool,
  ...longWorkTools,
  ...stepTools,
  ...cardTools,
];

const isPermitted = ({ facts }: { readonly facts: ToolFacts }, run: RunFacts) =>
  missingReasonOf(facts, run) === undefined;

const firstOfEach = <Declared>(
  declarations: readonly Declared[],
  keyOf: (declared: Declared) => string
): readonly Declared[] => {
  const first = new Map<string, Declared>();
  for (const declared of declarations) {
    if (!first.has(keyOf(declared))) {
      first.set(keyOf(declared), declared);
    }
  }
  return [...first.values()];
};

const joinedToolOf = (
  { operations, ...joined }: JoinedToolDeclaration,
  run: ToolRun,
  beside: ToolsBesideThis
): AgentTool | undefined => {
  const permitted = firstOfEach(
    operations.filter((operation) => isPermitted(operation, run.facts)),
    ({ op }) => op
  ).flatMap(({ op, hint, make }) => {
    const tool = make(run, beside);
    return tool === undefined
      ? []
      : [[op, { ...tool, ability: { ...joined.ability, hint } }] as const];
  });
  return permitted.length === 0
    ? undefined
    : joinedTool({ ...joined, operations: Object.fromEntries(permitted) });
};

const offerableOf = (
  declarations: readonly DeclaredTool[]
): readonly DeclaredTool[] =>
  declarations.flatMap((declared): readonly DeclaredTool[] => {
    if (!isJoined(declared)) {
      return declared.offerable === true ? [declared] : [];
    }
    return [
      {
        ...declared,
        operations: declared.operations.filter(
          ({ offerable }) => offerable === true
        ),
      },
    ];
  });

export const toolsOfRun = (
  run: ToolRun,
  declarations: readonly DeclaredTool[] = everyTool
): AgentTools => {
  const beside = {
    names: () => new Set(Object.keys(tools)),
    offerable: () =>
      toolsOfRun(
        { ...run, facts: runFacts.afterTap },
        offerableOf(declarations)
      ),
  };
  const permitted = firstOfEach(
    declarations.filter((declared) =>
      waysOf(declared).some((way) => isPermitted(way, run.facts))
    ),
    ({ name }) => name
  );
  const tools: AgentTools = Object.fromEntries(
    permitted.flatMap((declared) => {
      const tool = isJoined(declared)
        ? joinedToolOf(declared, run, beside)
        : declared.make(run, beside);
      return tool === undefined ? [] : [[declared.name, tool]];
    })
  );
  return tools;
};
