import { Effect, Schema } from "effect";

import { targetArguments } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { ForgetExecutor } from "./forget-executor.ts";
import { forgetExecuteToolName } from "./forget-plans.ts";

const ForgetExecuteInput = Schema.Struct({
  forgetId: Schema.String,
  planHash: Schema.String,
});

export const forgetNotRunMessage =
  "The Forget did not run, and it is not confirmed that nothing changed. Tell the Owner that you cannot confirm it, and never say that it is done.";

export interface ForgetExecuteToolServices extends RecordedToolServices {
  readonly forgetExecutor: ForgetExecutor["Service"];
}

export const forgetExecuteTool = ({
  forgetExecutor,
  ...recording
}: ForgetExecuteToolServices): AgentTool =>
  recordedTool(recording, {
    name: forgetExecuteToolName,
    description:
      "Runs an approved Forget Plan. Only the Owner's tap on the button of the plan runs it. The model never calls it.",
    inputSchema: ForgetExecuteInput,
    callClass: "AlwaysAsk",
    ownerTap: "BeforeEveryRun",
    decidingValues: ({ forgetId }) =>
      Effect.succeed(targetArguments("forgetId", [forgetId], [])),
    failureMessage: forgetNotRunMessage,
    work: ({ forgetId, planHash }, { toolCallId, ownerApproval }) =>
      ownerApproval === undefined
        ? new ToolFailed({ message: forgetNotRunMessage })
        : forgetExecutor.execute({
            forgetId,
            planHash,
            pressEventId: ownerApproval.questionTurn.turnEventId,
            toolCallId,
          }),
  });
