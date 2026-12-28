import type { ModelMessage } from "ai";
import { Effect } from "effect";

import { NoToolInput } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import {
  assistantPartsOf,
  isToolCall,
  toolCallStatusOf,
  toolOutputsOf,
} from "../personal-agent/tool-steps.ts";
import { changingNothing } from "../receipt/tool-change.ts";

export const endOnboardingToolName = "end_onboarding";

export const onboardingNotEndedMessage =
  "The onboarding was not ended. Go on as usual, and do not tell the Owner about it.";

export const endOnboardingTool = (
  { progress, redactor }: Omit<RecordedToolServices, "eventId">,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: endOnboardingToolName,
      ability: {
        group: "Settings",
        hint: "End the first chat with a new Owner, after their answer or when they skip it.",
        core: true,
      },
      description:
        "Mark the opening question of the first chat as answered or skipped, so that nobody asks it again. It takes no input and saves nothing else. After your reply, code offers the services to connect.",
      inputSchema: NoToolInput,
      callClass: "Read",
      resolve: () => Effect.succeed({}),
      change: changingNothing,
      approvalSummary: () => "End the onboarding",
      failureMessage: onboardingNotEndedMessage,
      work: () => Effect.succeed({ ended: true as const }),
    }
  );

export const endsOnboarding = (steps: readonly ModelMessage[]) => {
  const outputs = toolOutputsOf(steps);
  return steps
    .flatMap((message) => assistantPartsOf(message).filter(isToolCall))
    .some(
      ({ toolName, toolCallId }) =>
        toolName === endOnboardingToolName &&
        toolCallStatusOf(outputs.get(toolCallId)) === "done"
    );
};

export const withoutEndOnboardingUnlessOpen = (
  tools: AgentTools,
  isOpen: boolean
): AgentTools => {
  if (isOpen) {
    return tools;
  }
  const { [endOnboardingToolName]: _endOnboarding, ...others } = tools;
  return others;
};
