import { approvalButtonLabels } from "@repo/contracts/approval";

export const codeButtonLabels = {
  approve: approvalButtonLabels.approve,
  reject: approvalButtonLabels.reject,
  details: approvalButtonLabels.details,
  decline: approvalButtonLabels.decline,
} as const;

export const alwaysForLabel = (target: string) =>
  `${approvalButtonLabels.alwaysFor} ${target}`;

export const batchButtonLabels = {
  approveAll: approvalButtonLabels.approveAll,
  rejectAll: approvalButtonLabels.rejectAll,
  choose: approvalButtonLabels.choose,
  back: approvalButtonLabels.back,
  run: (selected: number) => `${approvalButtonLabels.run} ${selected}`,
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
