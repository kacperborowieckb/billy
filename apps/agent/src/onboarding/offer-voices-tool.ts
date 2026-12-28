import { Effect, Option, Schema } from "effect";

import { noDecidingValues } from "../approval/deciding-values.ts";
import { proposalNotRunnableMessage } from "../approval/make-proposal-tool.ts";
import {
  agentTool,
  effectInputSchema,
  NoToolInput,
  ToolFailed,
} from "../model-gateway/agent-tool.ts";
import { voiceCard } from "./voice-card.ts";

export const offerVoicesToolName = "offer_voices";

export const offerVoicesTool = agentTool({
  ability: {
    group: "Settings",
    hint: "Offer the Owner a card with your voices, one button for each.",
  },
  description:
    "Send the Owner the card with your voices under your reply. It takes no input. Code writes the whole card: the question, a sample of each voice, and one button for each. Nothing changes before a tap. Write nothing about the card or the voices in your reply.",
  callClass: "AlwaysAsk",
  decidingValues: noDecidingValues,
  inputSchema: effectInputSchema(NoToolInput),
  codeOffer: {
    isInput: Schema.is(NoToolInput),
    of: () => Effect.succeed(Option.some(voiceCard)),
  },
  execute: () =>
    Effect.fail(new ToolFailed({ message: proposalNotRunnableMessage })),
});
