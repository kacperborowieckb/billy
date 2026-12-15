export const estimatedBytesPerToken = 3;
const utf8 = new TextEncoder();

export const estimatedTokensOf = (text: string) =>
  Math.ceil(utf8.encode(text).byteLength / estimatedBytesPerToken);
