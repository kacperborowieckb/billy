import { coachingInstructions } from "../coaching/coaching-words.ts";
import { firstLookInstructions } from "../first-look/first-look-section.ts";
import { firstLookBehaviorOf } from "../first-look/first-look-values.ts";
import { mainConversationInstructions } from "../personal-agent/main-conversation-instructions.ts";
import { proactiveInstructions } from "../personal-agent/proactive-section.ts";
import {
  replyInstructionsOf,
  replyToolsOf,
} from "../personal-agent/reply-request.ts";
import { scheduledTaskInstructions } from "../personal-agent/scheduled-task-section.ts";
import { systemPrompt } from "../personal-agent/system-prompt.ts";
import { triggerInstructions } from "../personal-agent/trigger-section.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import type { RunKind } from "../run-tools/run-facts.ts";
import type { ModelCallKind } from "./model-call-kind.ts";

const reply = (
  name: string,
  startedBy: string,
  onboardingIsOpen: boolean
): ModelCallKind => ({
  name,
  startedBy,
  run: { kind: "ownerMessage", facts: runFacts.ownerMessage },
  toolsOf: (toolsOfFacts, { replyTools, channel }) =>
    replyToolsOf(replyTools, toolsOfFacts, {
      showsOwnerProofLinks: channel.showsOwnerProofLinks,
      onboardingIsOpen,
    }),
  systemOf: ({ behavior, channel }, tools) =>
    systemPrompt({
      behavior,
      tools,
      instructions: replyInstructionsOf(channel),
    }),
  isMainConversation: true,
});

const sideSession = (
  name: string,
  startedBy: string,
  { kind, instructions }: { kind: RunKind; instructions: string }
): ModelCallKind => ({
  name,
  startedBy,
  run: { kind, facts: runFacts[kind] },
  systemOf: ({ behavior }, tools) =>
    systemPrompt({ behavior, tools, instructions: [instructions] }),
});

const firstLook = sideSession(
  "First look",
  "The Owner connected a service for the first time, and Billy looks once at what is in it.",
  { kind: "firstLook", instructions: firstLookInstructions }
);

export const replyCalls = [
  reply(
    "Chat reply",
    "The Owner wrote one or more messages in the chat.",
    false
  ),
  reply(
    "Chat reply in the first chat",
    "A new Owner wrote in the chat, and the onboarding is open.",
    true
  ),
  {
    name: "Reply after a tap",
    startedBy:
      "The Owner approved a call, the call ran, and Billy tells the result.",
    run: { kind: "afterTap", facts: runFacts.afterTap },
    toolsOf: (toolsOfFacts, { replyTools }) => ({
      ...replyTools.tools,
      ...toolsOfFacts,
    }),
    systemOf: ({ behavior, channel }, tools) =>
      systemPrompt({
        behavior,
        tools,
        instructions: mainConversationInstructions(channel.reactionChoices),
      }),
    isMainConversation: true,
  },
] as const satisfies readonly ModelCallKind[];

export const scheduledTaskCalls = [
  sideSession(
    "Scheduled Task",
    "A Schedule with a task of the Owner came due.",
    { kind: "scheduledTask", instructions: scheduledTaskInstructions }
  ),
  {
    ...firstLook,
    systemOf: (state, tools) =>
      firstLook.systemOf(
        { ...state, behavior: firstLookBehaviorOf(state.behavior) },
        tools
      ),
  },
] as const satisfies readonly ModelCallKind[];

export const proactiveCalls = [
  sideSession(
    "Proactive Message",
    "The Brief, a follow-up, or a check that Billy planned came due.",
    { kind: "followUp", instructions: proactiveInstructions }
  ),
  sideSession(
    "Coaching suggestion",
    "Code found a signal in the numbers of a Routine.",
    { kind: "coaching", instructions: coachingInstructions }
  ),
] as const satisfies readonly ModelCallKind[];

export const triggerCalls = [
  sideSession(
    "Trigger Turn",
    "The check of a watch found something new, and the watch asks the model.",
    { kind: "trigger", instructions: triggerInstructions }
  ),
] as const satisfies readonly ModelCallKind[];
