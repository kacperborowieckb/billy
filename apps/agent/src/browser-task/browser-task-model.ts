import type { AssistantModelMessage, ModelMessage } from "ai";
import { Effect, Option } from "effect";

import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { toolDeclarationsOf } from "../model-gateway/in-process-tool-host.ts";
import type { ModelGateway } from "../model-gateway/model-gateway.ts";
import { noToolHost } from "../model-gateway/tool-host.ts";
import type { ToolHost } from "../model-gateway/tool-host.ts";
import { removedFromTrace } from "../tracing/read-tool-trace.ts";
import {
  browserMoveOf,
  browserMoveTools,
  formMoveTools,
} from "./browser-moves.ts";
import type { BrowserMove, NextMove } from "./browser-moves.ts";
import {
  browserTaskMessage,
  browserTaskSystemText,
  formTaskSystemText,
  tracedBrowserTaskMessage,
} from "./browser-task-prompt.ts";
import type {
  BrowserTaskGoal,
  BrowserTaskView,
} from "./browser-task-prompt.ts";
import type { BrowserTaskFailureReason } from "./browser-task-result.ts";

const moveHostOf = (tools: AgentTools): ToolHost => ({
  ...noToolHost,
  declarations: toolDeclarationsOf(tools),
});

const browserMoveHost = moveHostOf(browserMoveTools);

const formMoveHost = moveHostOf(formMoveTools);

type AnswerPart = Exclude<AssistantModelMessage["content"], string>[number];

const partWithoutSiteText = (part: AnswerPart): readonly AnswerPart[] => {
  switch (part.type) {
    case "text":
    case "reasoning": {
      return [{ type: part.type, text: removedFromTrace }];
    }
    case "tool-call": {
      const { type, toolCallId, toolName } = part;
      return [
        { type, toolCallId, toolName, input: { removed: removedFromTrace } },
      ];
    }
    default: {
      return [];
    }
  }
};

const answerWithoutSiteText = (message: ModelMessage): ModelMessage => {
  if (message.role !== "assistant") {
    return { role: "user", content: removedFromTrace };
  }
  return {
    role: "assistant",
    content:
      typeof message.content === "string"
        ? removedFromTrace
        : message.content.flatMap(partWithoutSiteText),
  };
};

interface BrowserTaskModel {
  readonly modelGateway: ModelGateway["Service"];
  readonly eventId: string;
  readonly task: BrowserTaskGoal;
  readonly pageMaxCharacters: number;
  readonly deadlineAtMillis: number;
}

export const nextMoveFromModel = ({
  modelGateway,
  eventId,
  task,
  pageMaxCharacters,
  deadlineAtMillis,
}: BrowserTaskModel): NextMove<BrowserTaskView, BrowserTaskFailureReason> => {
  const preparesForm = task.form !== undefined;
  return (view) =>
    modelGateway
      .generate({
        task: "background_job",
        eventId,
        system: preparesForm ? formTaskSystemText : browserTaskSystemText,
        messages: [browserTaskMessage(task, view, pageMaxCharacters)],
        tracedForm: {
          messages: [tracedBrowserTaskMessage(task, view)],
          responseOf: answerWithoutSiteText,
        },
        toolHost: preparesForm ? formMoveHost : browserMoveHost,
        messagesReadOnce: true,
        stepLimit: 1,
        deadlineAtMillis,
      })
      .pipe(
        Effect.map(({ endedWith }) =>
          browserMoveOf(endedWith[0], { preparesForm })
        ),
        Effect.catchTags({
          StepLimitReached: () => Effect.succeed(Option.none<BrowserMove>()),
          ModelUnavailable: ({ errorKind }) =>
            Effect.fail(
              errorKind.kind === "turn_time_limit"
                ? ("time_limit" as const)
                : ("model_failed" as const)
            ),
          EffectDrizzleQueryError: Effect.die,
        })
      );
};
