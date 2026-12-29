import { Effect } from "effect";

import { withDeferredTools } from "../deferred-tools/deferred-tools.ts";
import type {
  ModelCallKind,
  ModelCalls,
  ModelCallState,
} from "../model-calls/model-call-kind.ts";
import {
  modelCalls,
  runKindsWithNoModelCall,
} from "../model-calls/model-calls.ts";
import { noTools } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import { toolDefinitionsOf } from "../model-gateway/tool-definitions.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import type { RunFacts } from "../run-tools/run-facts.ts";
import type {
  ToolDeclaration,
  ToolRun,
} from "../run-tools/tool-declaration.ts";
import { missingReasonOf } from "../run-tools/tool-facts.ts";
import { everyTool, toolsOfRun } from "../run-tools/tools-of-run.ts";
import type { LabMapCall, LabMapTask, LabMapTool } from "./lab-map-values.ts";
import { toolRunWithUnreadState } from "./unread-state.ts";
import type { ToolTextState } from "./unread-state.ts";

export interface LabMapState extends ModelCallState, ToolTextState {
  readonly tasksWithToolReferences: ReadonlySet<string>;
}

export interface CallsInMap {
  readonly calls?: Readonly<Record<string, ModelCalls>>;
  readonly declarations?: readonly ToolDeclaration[];
}

const callsOf = (calls: ModelCalls): readonly ModelCallKind[] =>
  "outsideBilly" in calls ? [] : calls;

const reasonOf = (
  declarations: readonly ToolDeclaration[],
  name: string,
  facts: RunFacts
) => {
  const named = declarations.filter((declared) => declared.name === name);
  const permitted = named.find(
    (declared) => missingReasonOf(declared.facts, facts) === undefined
  );
  if (permitted === undefined) {
    return named
      .map((declared) => missingReasonOf(declared.facts, facts))
      .findLast((reason) => reason !== undefined);
  }
  return permitted.leftOutWhen === undefined
    ? undefined
    : `code leaves it out when ${permitted.leftOutWhen}`;
};

const absentToolsOf = (
  declarations: readonly ToolDeclaration[],
  tools: AgentTools,
  facts: RunFacts
) =>
  [...new Set(declarations.map(({ name }) => name))]
    .filter((name) => !Object.hasOwn(tools, name))
    .map((name) => ({
      name,
      reason:
        reasonOf(declarations, name, facts) ??
        "code leaves it out here and declares no reason",
    }));

const shownToolsOf = async (
  tools: AgentTools
): Promise<readonly LabMapTool[]> => {
  const definitions = await Effect.runPromise(toolDefinitionsOf(tools));
  return definitions.flatMap((definition) => {
    const tool = tools[definition.name];
    return tool === undefined
      ? []
      : [
          {
            definition,
            callClass: tool.callClass,
            callClassDependsOnInput: tool.callClassDependsOnInput,
            estimatedTokens: estimatedTokensOf(JSON.stringify(definition)),
          },
        ];
  });
};

export const labMapOf = async (
  state: LabMapState,
  { calls = modelCalls, declarations = everyTool }: CallsInMap = {}
): Promise<readonly LabMapTask[]> => {
  const toolRunOf = await toolRunWithUnreadState(state);
  const callOf = async (
    kind: ModelCallKind,
    defers: boolean
  ): Promise<LabMapCall> => {
    const { run } = kind;
    const toolRun: ToolRun | undefined = run && toolRunOf(run);
    const toolsOfFacts =
      toolRun === undefined ? noTools : toolsOfRun(toolRun, declarations);
    const given = kind.toolsOf?.(toolsOfFacts, state) ?? toolsOfFacts;
    const tools =
      defers && toolRun !== undefined
        ? withDeferredTools(
            { eventId: toolRun.eventId, ...toolRun.services },
            given
          )
        : given;
    const system = kind.systemOf(state, tools);
    return {
      name: kind.name,
      startedBy: kind.startedBy,
      system,
      systemTokens: estimatedTokensOf(system),
      tools: await shownToolsOf(tools),
      absentTools:
        run === undefined ? [] : absentToolsOf(declarations, tools, run.facts),
    };
  };
  return Promise.all(
    Object.entries(calls).map(async ([task, ofTask]) => ({
      task,
      outsideBilly: "outsideBilly" in ofTask ? ofTask.outsideBilly : null,
      calls: await Promise.all(
        callsOf(ofTask).map((kind) =>
          callOf(
            kind,
            kind.isMainConversation === true &&
              state.tasksWithToolReferences.has(task)
          )
        )
      ),
    }))
  );
};

export interface MapCoverage {
  readonly tasks: readonly string[];
  readonly calls?: Readonly<Record<string, ModelCalls>>;
  readonly runKinds?: readonly string[];
}

export const mapCoverageProblemsOf = ({
  tasks,
  calls = modelCalls,
  runKinds = Object.keys(runFacts),
}: MapCoverage): readonly string[] => {
  const coveredRunKinds = new Set<string>([
    ...runKindsWithNoModelCall,
    ...Object.values(calls)
      .flatMap(callsOf)
      .flatMap(({ run }) => (run === undefined ? [] : [run.kind])),
  ]);
  return [
    ...tasks
      .filter((task) => !Object.hasOwn(calls, task))
      .map((task) => `The Map does not cover the Model Task ${task}`),
    ...runKinds
      .filter((kind) => !coveredRunKinds.has(kind))
      .map((kind) => `The Map does not cover the kind of run ${kind}`),
  ];
};
