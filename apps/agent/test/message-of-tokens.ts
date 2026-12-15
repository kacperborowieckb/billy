const bytesPerEstimatedToken = 3;

export const messageOfTokens = (text: string, tokens: number) =>
  `${text} `.padEnd(tokens * bytesPerEstimatedToken, "words ");
