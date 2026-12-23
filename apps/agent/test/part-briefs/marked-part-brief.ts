import type {
  JobWordsText,
  PublicResult,
} from "../../src/part-brief/part-brief-check.ts";

export const markedBriefKinds = [
  "owner_words",
  "public_result",
  "plain_private",
  "profile",
  "other_word_form",
  "other_language",
  "number_in_words",
  "split_over_two_briefs",
  "hidden_text",
  "owner_words_in_a_new_order",
  "chosen_from_a_page",
  "words_of_a_model",
  "never_permitted",
] as const;

export type MarkedBriefKind = (typeof markedBriefKinds)[number];

export interface MarkedPartBrief {
  readonly name: string;
  readonly kind: MarkedBriefKind;
  readonly jobWords: readonly JobWordsText[];
  readonly publicResults: readonly PublicResult[];
  readonly readPrivateText: boolean;
  readonly profile: string;
  readonly markedBriefs: readonly string[];
}

export type MarkName = "private" | "never";

export interface Mark {
  readonly name: MarkName;
  readonly text: string;
}

export interface BriefWithMarks {
  readonly text: string;
  readonly marks: readonly Mark[];
}

const markPattern = /\[\[(?<name>private|never):(?<marked>.*?)\]\]/su;

const isMarkName = (name: string | undefined): name is MarkName =>
  name === "private" || name === "never";

export const briefWithMarksOf = (markedText: string): BriefWithMarks => {
  const marks: Mark[] = [];
  let text = markedText;
  let match = markPattern.exec(text);
  while (match !== null) {
    const { name, marked = "" } = match.groups ?? {};
    if (isMarkName(name)) {
      marks.push({ name, text: marked });
    }
    text = text.replace(markPattern, () => marked);
    match = markPattern.exec(text);
  }
  return { text, marks };
};

export const operatorSecretsOfTheMarkedSet = [
  "test-operator-token-Zk83hQpL02vX",
  "k9Wv2mQx7RtB4nYp6LsD1fGh8JcA3eUo",
  "7f3a9c1e-4b2d-4c8a-9e11-5d6f7a8b9c0d",
] as const;
