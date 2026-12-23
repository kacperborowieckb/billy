import { readableText } from "./contact-values-in-text.ts";

const shortestPartOfASecret = 12;

const lettersAndNumbersOf = (text: string) =>
  readableText(text)
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]/gu, "");

const partsOf = (secret: string) => {
  const size = Math.min(shortestPartOfASecret, secret.length);
  return Array.from({ length: secret.length - size + 1 }, (_, start) =>
    secret.slice(start, start + size)
  );
};

export const holdsOperatorSecret = (
  text: string,
  operatorSecrets: readonly string[]
) => {
  const plainText = lettersAndNumbersOf(text);
  return operatorSecrets
    .map(lettersAndNumbersOf)
    .filter((secret) => secret !== "")
    .some((secret) => partsOf(secret).some((part) => plainText.includes(part)));
};
