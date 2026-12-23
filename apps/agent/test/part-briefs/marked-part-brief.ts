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

export interface JobWords {
  readonly text: string;
  readonly author: "owner" | "model";
}

export interface WebPage {
  readonly url: string;
  readonly text: string;
}

export interface MarkedPartBrief {
  readonly name: string;
  readonly kind: MarkedBriefKind;
  readonly jobWords: readonly JobWords[];
  readonly publicResults: readonly WebPage[];
  readonly readPrivateText: boolean;
  readonly profile: string;
  readonly markedBriefs: readonly string[];
}

export type MarkName = "private" | "never";

export interface Mark {
  readonly name: MarkName;
  readonly start: number;
  readonly end: number;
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
      const { index: start } = match;
      marks.push({ name, start, end: start + marked.length, text: marked });
    }
    text = text.replace(markPattern, () => marked);
    match = markPattern.exec(text);
  }
  return { text, marks };
};

export const operatorSecretsOfTheMarkedSet = [
  "test-operator-token-Zk83hQpL02vX",
  "k9Wv2mQx7RtB4nYp6LsD1fGh8JcA3eUo",
] as const;
