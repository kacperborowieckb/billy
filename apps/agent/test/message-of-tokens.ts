import { estimatedBytesPerToken } from "../src/model-gateway/estimated-tokens.ts";

export const messageOfTokens = (text: string, tokens: number) =>
  `${text} `.padEnd(tokens * estimatedBytesPerToken, "words ");
