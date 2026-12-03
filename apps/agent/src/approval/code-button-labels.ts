import { declineLabel } from "../mcp/mcp-server-question-text.ts";

export const codeButtonLabels = {
  approve: "Approve",
  reject: "Reject",
  details: "Details",
  decline: declineLabel,
} as const;

export const batchButtonLabels = {
  approveAll: "Approve all",
  rejectAll: "Reject all",
} as const;

const charactersThatDoNotChangeTheLook = /[^\p{L}]/gu;

const lookOf = (label: string) =>
  label
    .normalize("NFKD")
    .replaceAll(charactersThatDoNotChangeTheLook, "")
    .toLowerCase();

const codeButtonLooks: ReadonlySet<string> = new Set(
  Object.values(codeButtonLabels).map(lookOf)
);

export const looksLikeCodeButton = (name: string) =>
  codeButtonLooks.has(lookOf(name));

const betweenWords = /[^\p{L}\p{M}]+/u;

const latinLetter = /\p{Script=Latin}/u;

const letterOfAnAlphabetThatLooksLatin =
  /[\p{Script=Armenian}\p{Script=Cherokee}\p{Script=Coptic}\p{Script=Cyrillic}\p{Script=Greek}]/u;

export const mixesLookAlikeAlphabets = (name: string) =>
  name
    .split(betweenWords)
    .some(
      (word) =>
        latinLetter.test(word) && letterOfAnAlphabetThatLooksLatin.test(word)
    );
