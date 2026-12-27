import { textWithoutControlKeys } from "../browser/browser-step.ts";
import type { ContactDetail } from "../contact-details/contact-details.ts";
import { canFill } from "../prepared-form/detail-fields.ts";
import { joinedWords } from "../prepared-form/form-message.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import { valuesToSend } from "./values-to-send.ts";

export const longestCard = 3500;

const longestLabel = 32;

export const sendLabel = "Send it";

const line = (text: string) => `- ${text.replaceAll(/\s+/gu, " ").trim()}`;

const quoted = (text: string) => `"${text}"`;

const hasNoFieldForText = ({ text, textField }: PreparedForm) =>
  text !== undefined && textField === undefined;

export const whyNoCardFor = (form: PreparedForm): string | undefined => {
  if (form.unnamedTerms.length > 0) {
    return "the page has terms that code cannot tick by name";
  }
  if (form.hasUnclearChoice) {
    return "code cannot name one choice exactly";
  }
  if (form.openFields.length > 0) {
    return "the form asks for more than the kept details";
  }
  if (!canFill(form.detailFields)) {
    return "code cannot tell which part of a detail goes in which field";
  }
  return hasNoFieldForText(form) && form.facts.length === 0
    ? "the form has no field for the text"
    : undefined;
};

const offerLinesOf = (form: PreparedForm) => [
  ...form.facts.map(({ quote }) => line(quote)),
  ...form.conditions.map(line),
  ...form.choicesToCheck.map(line),
  ...form.filled.map(line),
  ...form.options.map(line),
];

const agreementLinesOf = ({
  terms,
  termsByTheTap,
  laterQuote,
  question,
}: PreparedForm) => [
  ...(terms.length === 0
    ? []
    : [`Your tap accepts ${joinedWords(terms.map(quoted))}.`]),
  ...(termsByTheTap.length === 0
    ? []
    : [`The site says: ${joinedWords(termsByTheTap.map(quoted))}`]),
  ...(question === undefined
    ? []
    : [`The site then asks ${quoted(question)}, and I answer yes.`]),
  ...(laterQuote === undefined
    ? []
    : ["The place confirms it later, so it is not booked at once."]),
];

const sentLinesOf = (
  form: PreparedForm,
  details: readonly ContactDetail[]
): readonly string[] | undefined => {
  const values = valuesToSend(form, details);
  if (values === undefined) {
    return undefined;
  }
  const lines = [
    ...new Set(
      values.map(({ words, value }) => line(`Your ${words}: ${value}`))
    ),
    ...(form.text === undefined || hasNoFieldForText(form)
      ? []
      : [`- Your text: ${quoted(textWithoutControlKeys(form.text))}`]),
  ];
  return [
    ...(lines.length === 0 ? [] : ["", `${form.host} gets:`, ...lines]),
    ...(form.text !== undefined && hasNoFieldForText(form)
      ? [
          "",
          `The form has no field for your text, so it is not sent: ${quoted(textWithoutControlKeys(form.text))}`,
        ]
      : []),
    ...(agreementLinesOf(form).length === 0
      ? []
      : ["", ...agreementLinesOf(form)]),
  ];
};

const isShared = (lists: readonly (readonly string[])[]) => {
  const [first] = lists;
  return lists.every((list) => JSON.stringify(list) === JSON.stringify(first));
};

const ownLinesOf = (
  lines: readonly string[],
  shared: readonly string[]
): readonly string[] => lines.filter((text) => !shared.includes(text));

const namingKinds = ["time", "date", "what", "place", "price"] as const;

const labelOfFact = (
  { facts }: PreparedForm,
  kind: (typeof namingKinds)[number]
) => {
  const [fact, ...others] = facts.filter((one) => one.kind === kind);
  const label = fact?.quote.replace(/^[^\d:]+:\s*/u, "").trim();
  return others.length === 0 && label !== undefined && label !== ""
    ? label
    : undefined;
};

const labelsOf = (forms: readonly PreparedForm[]): readonly string[] =>
  namingKinds
    .map((kind) => forms.map((form) => labelOfFact(form, kind)))
    .map((labels) => labels.filter((label) => label !== undefined))
    .find(
      (labels) =>
        new Set(labels).size === forms.length &&
        labels.every((label) => label.length <= longestLabel)
    ) ?? forms.map((_, index) => `Option ${index + 1}`);

export interface FormCard {
  readonly text: string;
  readonly labels: readonly string[];
}

const cardOfOne = (form: PreparedForm, sent: readonly string[]): FormCard => ({
  text: [`Send this to ${form.host}?`, ...offerLinesOf(form), ...sent].join(
    "\n"
  ),
  labels: [sendLabel],
});

const cardOfMany = (
  forms: readonly PreparedForm[],
  sent: readonly (readonly string[])[]
): FormCard => {
  const lines = forms.map(offerLinesOf);
  const shared = (lines[0] ?? []).filter((text) =>
    lines.every((other) => other.includes(text))
  );
  const own = lines.map((list) => ownLinesOf(list, shared));
  const labels = labelsOf(forms);
  const isSentShared = isShared(sent);
  const hosts = new Set(forms.map(({ host }) => host));
  return {
    text: [
      `Which one do I send to ${joinedWords([...hosts])}?`,
      ...shared,
      ...forms.flatMap((_, index) => [
        "",
        `${labels[index]}:`,
        ...(own[index] ?? []),
        ...(isSentShared ? [] : (sent[index] ?? [])),
      ]),
      ...(isSentShared ? (sent[0] ?? []) : []),
    ].join("\n"),
    labels,
  };
};

export const formCardOf = (
  forms: readonly PreparedForm[],
  details: readonly ContactDetail[]
): FormCard | undefined => {
  const sent = forms.map((form) => sentLinesOf(form, details));
  const [form] = forms;
  if (form === undefined || !sent.every((lines) => lines !== undefined)) {
    return undefined;
  }
  const card =
    forms.length === 1
      ? cardOfOne(form, sent[0] ?? [])
      : cardOfMany(forms, sent);
  return card.text.length > longestCard ? undefined : card;
};
