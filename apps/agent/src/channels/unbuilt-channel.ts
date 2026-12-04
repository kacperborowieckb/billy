import { Effect } from "effect";

import type { ChannelName } from "./channel-name.ts";
import type { Channel } from "./channel.ts";
import { TypingNotShown } from "./typing-not-shown.ts";

const noAllowedReaction: string | undefined = undefined;

export const unbuiltChannel = (name: ChannelName): Channel["Service"] => {
  const reason = `The ${name} Channel cannot send yet`;
  const failed = Effect.succeed({ _tag: "Failed", reason } as const);
  return {
    name,
    send: () => failed,
    sendWithApprovals: () => failed,
    editApprovalMessage: () => failed,
    sendDocument: () => failed,
    sendOwnerProofLink: () => failed,
    answerPress: () => Effect.void,
    react: () => failed,
    allowedReaction: () => noAllowedReaction,
    reactionChoices: [],
    showTyping: () => Effect.fail(new TypingNotShown({ reason })),
  };
};
