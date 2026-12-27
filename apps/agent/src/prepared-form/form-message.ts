import { contactDetailWords } from "../contact-details/contact-detail-names.ts";
import type {
  FormFact,
  FormReport,
  FormStopReason,
  PreparedForm,
} from "./prepared-form.ts";

export const stopTexts: Readonly<Record<FormStopReason, string>> = {
  asks_password: "the site asks you to sign in",
  asks_code: "the site asks for a code that it sends to you",
  asks_payment: "the site asks for a payment",
  asks_name: "the site asks for a name before it goes on",
  asks_email: "the site asks for an email address before it goes on",
  asks_phone: "the site asks for a phone number before it goes on",
  asks_address: "the site asks for an address before it goes on",
  asks_identity:
    "the site asks for a date of birth or the number of an identity document",
  sends_form: "the next step sends a form",
  writes_text: "the next step needs a text from you",
  lasting_effect: "the next step already has an effect on the site",
  unknown_effect: "the next step can already have an effect on the site",
  sends_contact: "the next step gives your contact details to the site",
  uploads_file: "the site asks for a file",
  sending_stopped:
    "the site goes on only when it gets data, and I send nothing before you agree",
  block_page: "the site does not let me in",
  challenge: "the site asks for proof that a person is there",
  excluded_site: "the terms of the site do not permit automated visits",
};

const joinedClauses = (clauses: readonly string[]) => {
  const last = clauses.at(-1) ?? "";
  return clauses.length < 2
    ? last
    : `${clauses.slice(0, -1).join(", ")}, and ${last}`;
};

export const joinedWords = (words: readonly string[]) =>
  words.length < 3 ? words.join(" and ") : joinedClauses(words);

const quoted = (text: string) => `"${text}"`;

const factLinesOf = (facts: readonly FormFact[]) =>
  facts.map(({ quote }) => `- ${quote.replaceAll(/\s+/gu, " ").trim()}`);

const thingsToDoOf = ({ details, openFields, terms, submit }: PreparedForm) => {
  const fields = [
    ...details.map((name) => contactDetailWords[name]),
    ...openFields.map(quoted),
  ];
  return [
    ...(fields.length === 0 ? [] : [`fill in your ${joinedWords(fields)}`]),
    ...(terms.length === 0 ? [] : [`accept ${joinedWords(terms.map(quoted))}`]),
    `tap ${quoted(submit.name)}`,
  ];
};

const textLinesOf = ({ text, textField }: PreparedForm) => {
  if (text === undefined) {
    return [];
  }
  return textField === undefined
    ? [`- The form has no field for your text: ${quoted(text)}`]
    : [`- Your text: ${quoted(text)}`];
};

const choiceLinesOf = ({ choicesToCheck, linkKeepsChoices }: PreparedForm) => [
  ...(choicesToCheck.length === 0
    ? []
    : [
        `On the way I also chose ${joinedWords(choicesToCheck.map(quoted))}. Check that before you finish.`,
      ]),
  ...(linkKeepsChoices
    ? []
    : [
        "The link opens the page as it was before my choices, so make them again there.",
      ]),
];

const formLinesOf = (form: PreparedForm) => [
  ...factLinesOf(form.facts),
  ...form.options.map((option) => `- ${option}`),
  ...textLinesOf(form),
  "",
  `To finish, ${joinedClauses(thingsToDoOf(form))}: ${form.url}`,
  ...choiceLinesOf(form),
  ...(form.laterQuote === undefined
    ? []
    : ["The place then confirms it later."]),
];

const hostsOf = (forms: readonly PreparedForm[]) =>
  joinedWords([...new Set(forms.map(({ host }) => host))]);

const preparedMessageOf = (forms: readonly PreparedForm[]) => {
  const [form, ...others] = forms;
  if (form === undefined) {
    return "";
  }
  return others.length === 0
    ? [
        `The form at ${form.host} is ready, and nothing is sent yet:`,
        ...formLinesOf(form),
      ].join("\n")
    : [
        `${forms.length} forms at ${hostsOf(forms)} are ready, and nothing is sent yet.`,
        ...forms.flatMap((option, index) => [
          "",
          `Option ${index + 1}:`,
          ...formLinesOf(option),
        ]),
      ].join("\n");
};

export const formMessageOf = (report: FormReport) => {
  if (report._tag === "Prepared") {
    return preparedMessageOf(report.forms);
  }
  const { host, reason, url, ready } = report;
  return [
    `I stopped at ${host}, because ${stopTexts[reason]}. You can go on here: ${url}`,
    ...(ready.length === 0
      ? []
      : ["", "Chosen so far:", ...factLinesOf(ready)]),
  ].join("\n");
};
