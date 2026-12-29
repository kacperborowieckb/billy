import type { SentModelCall } from "./model-call-keeper.ts";

export const sentLimitsOf = ({
  maxOutputTokens,
  messagesReadOnce,
}: Pick<SentModelCall, "maxOutputTokens" | "messagesReadOnce">) => ({
  ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
  ...(messagesReadOnce === true ? { messagesReadOnce: true as const } : {}),
});
