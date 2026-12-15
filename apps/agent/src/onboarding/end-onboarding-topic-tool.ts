import { Effect, Schema } from "effect";

import type { Journal } from "../journal/journal.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { changingNothing } from "../receipt/tool-change.ts";
import {
  OnboardingOutcomeSchema,
  OnboardingTopicSchema,
} from "./onboarding-topics.ts";

export const endOnboardingTopicToolName = "end_onboarding_topic";

export const onboardingTopicNotEndedMessage =
  "The onboarding topic was not saved as ended. Go on as usual, and do not tell the Owner about it.";

export interface EndOnboardingTopicToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly journal: Journal["Service"];
}

const EndOnboardingTopicInputSchema = Schema.Struct({
  topic: OnboardingTopicSchema.pipe(
    Schema.annotate({ description: "The onboarding topic that is finished." })
  ),
  outcome: OnboardingOutcomeSchema.pipe(
    Schema.annotate({
      description:
        "answered when the Owner gave the answers and you saved them. skipped when the Owner declined or said to skip.",
    })
  ),
});

type EndOnboardingTopicInput = typeof EndOnboardingTopicInputSchema.Type;

export const endOnboardingTopicTool = (
  { journal, progress, redactor }: EndOnboardingTopicToolServices,
  eventId: string
) =>
  recordedTool<
    EndOnboardingTopicInput,
    EndOnboardingTopicInput & { readonly ended: true },
    unknown
  >(
    { eventId, progress, redactor },
    {
      name: endOnboardingTopicToolName,
      ability: {
        group: "Settings",
        hint: "End a topic of the first setup with the Owner when it is done or skipped.",
      },
      description:
        "Mark one onboarding topic as finished, so that you never ask about it again. Call it after you saved the answers of the Owner (outcome answered), or when the Owner declines the topic (outcome skipped). Call it once for each topic. It saves nothing else.",
      inputSchema: EndOnboardingTopicInputSchema,
      callClass: "Read",
      resolve: (input) => Effect.succeed(input),
      change: changingNothing,
      approvalSummary: ({ topic }) => `End the onboarding topic ${topic}`,
      failureMessage: onboardingTopicNotEndedMessage,
      work: (input) =>
        journal
          .append({ _tag: "OnboardingTopicEnded", eventId, ...input })
          .pipe(Effect.as({ ...input, ended: true as const })),
    }
  );
