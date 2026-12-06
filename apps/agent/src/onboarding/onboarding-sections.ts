import { proactiveMessageBudgetToolName } from "../preferences/proactive-message-budget-tool.ts";
import { quietHoursToolName } from "../preferences/quiet-hours-tool.ts";
import { setTimeZoneToolName } from "../preferences/set-time-zone-tool.ts";
import { updateProfileToolName } from "../profile/update-profile-tool.ts";
import { changeRoutineToolName } from "../routine/change-routine-tool-name.ts";
import { changeScheduleToolName } from "../schedule/change-schedule-tool.ts";
import { endOnboardingTopicToolName } from "./end-onboarding-topic-tool.ts";
import type { OnboardingTopic } from "./onboarding-topics.ts";

const topicQuestions: Record<OnboardingTopic, string> = {
  rhythm: `the daily rhythm of the Owner: the time zone (${setTimeZoneToolName}), the Quiet Hours (${quietHoursToolName}), and and, only when the Owner wants another time, the time of the Brief (${changeScheduleToolName} on the Brief). The Brief runs at the end of the Quiet Hours, so the Quiet Hours set its time. Wake time and work hours are optional: save them as Profile facts (${updateProfileToolName}) when the Owner gives them.`,
  goals_habits: `the goals of the Owner, the habits to start or stop, and how strict you should be. Save goals and habits as Profile facts (${updateProfileToolName}). When the Owner names a habit to do each day, also set it up as a Routine (${changeRoutineToolName}), so that code checks in each day. Strict means more messages: save it with ${proactiveMessageBudgetToolName} and as a Profile fact that states the wish.`,
  services:
    "the services to connect: Google Calendar, Gmail, and Notion. Offer the connect link of each that the Owner wants.",
};

export const onboardingConversationSection = (
  pending: readonly OnboardingTopic[]
) =>
  pending.length === 0
    ? []
    : [
        `Onboarding: the Owner has not set up these topics with you yet: ${pending.join(", ")}. Ask about one topic at a time, with one short question, in a reply where it fits, such as your first reply. Never ask a list of questions. Ask a topic once: when the Owner moves on, do not ask again in this chat. When an answer is not valid, such as an unknown time zone, say so and ask for it once more. Ask for no part that the Owner Context Block already shows, such as the time zone. When the Owner Context Block also says that the Identity Preset is not picked, make that offer in this reply and ask about the topic in a later reply, so that no reply holds two questions. Save each answer with the tool that fits. A topic that you may ask now: ${pending.map((topic) => `${topic} is ${topicQuestions[topic]}`).join(" ")} When a topic is done, or the Owner says to skip it, call ${endOnboardingTopicToolName} with that topic and the outcome answered or skipped. When you end the rhythm topic, say in one short sentence that the Owner can change any answer by telling you.`,
      ];

export const onboardingBriefSection = (topic: OnboardingTopic | undefined) =>
  topic === undefined
    ? []
    : [
        `Onboarding: end the Brief with one short question about ${topicQuestions[topic]} This one question is the only question in the Brief, and it needs a reply. Ask it once. When the Owner answers later, save it and call ${endOnboardingTopicToolName}.`,
      ];
