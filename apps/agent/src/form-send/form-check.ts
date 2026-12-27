import type { BrowserLook } from "../browser/browser-look.ts";
import { plainWordsOf } from "../browser/plain-words.ts";
import { shapeOf } from "../browser/settled-text.ts";
import { factsNotShown, prepareForm } from "../prepared-form/prepare-form.ts";
import type {
  FormFact,
  FormStopReason,
  PreparedForm,
} from "../prepared-form/prepared-form.ts";
import { numberOfSaved } from "../prepared-form/saved-path.ts";

export interface FormChange {
  readonly was?: string;
  readonly now?: string;
}

export type FormCheck =
  | { readonly _tag: "Same" }
  | {
      readonly _tag: "Changed";
      readonly form: PreparedForm;
      readonly changes: readonly FormChange[];
    }
  | { readonly _tag: "Gone"; readonly missing?: string }
  | { readonly _tag: "NotSent"; readonly why: string }
  | { readonly _tag: "Stopped"; readonly reason: FormStopReason };

const labelOf = (line: string) => {
  const end = line.indexOf(":");
  return end < 1 || /\d/u.test(line.slice(0, end))
    ? undefined
    : plainWordsOf(line.slice(0, end));
};

const linesOf = (text: string) => [
  ...new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
  ),
];

const newQuoteOf = (quote: string, settledText: string) => {
  const label = labelOf(quote);
  const alike = linesOf(settledText).filter((line) =>
    label === undefined
      ? shapeOf(line) === shapeOf(quote.trim())
      : labelOf(line) === label
  );
  return alike.length === 1 ? alike[0] : undefined;
};

const changesOfList = (
  saved: readonly string[],
  now: readonly string[]
): readonly FormChange[] => {
  const gone = saved.filter((text) => !now.includes(text));
  const added = now.filter((text) => !saved.includes(text));
  return Array.from(
    { length: Math.max(gone.length, added.length) },
    (_, index) => ({
      ...(gone[index] === undefined ? {} : { was: gone[index] }),
      ...(added[index] === undefined ? {} : { now: added[index] }),
    })
  );
};

const agreedTextsOf = ({
  options,
  filled,
  openFields,
  terms,
  termsByTheTap,
  unnamedTerms,
  conditions,
}: PreparedForm) => [
  ...options,
  ...filled,
  ...openFields,
  ...terms,
  ...termsByTheTap,
  ...unnamedTerms,
  ...conditions,
];

const labelsOfFields = ({ detailFields }: PreparedForm) =>
  detailFields.map(({ detail, part, field }) =>
    JSON.stringify([detail, part, field])
  );

const hasSameFields = (one: PreparedForm, other: PreparedForm) =>
  changesOfList(labelsOfFields(one), labelsOfFields(other)).length === 0;

interface FactsNow {
  readonly facts: readonly FormFact[];
  readonly changes: readonly FormChange[];
  readonly missing: string | undefined;
}

const factsNowOf = (
  look: BrowserLook,
  facts: readonly FormFact[]
): FactsNow => {
  const found = facts.map((fact) => {
    if (factsNotShown(look, [fact]).length === 0) {
      return { fact, was: undefined };
    }
    const now = newQuoteOf(fact.quote, look.settledText);
    return {
      fact: now === undefined ? undefined : { ...fact, quote: now },
      was: fact.quote,
    };
  });
  return {
    facts: found.flatMap(({ fact }) => (fact === undefined ? [] : [fact])),
    changes: found.flatMap(({ fact, was }) =>
      fact === undefined || was === undefined ? [] : [{ was, now: fact.quote }]
    ),
    missing: found.find(({ fact }) => fact === undefined)?.was,
  };
};

const dayChanged: FormCheck = {
  _tag: "NotSent",
  why: "the page gave me no date, and the day changed after I prepared the form",
};

export const checkForm = (
  saved: PreparedForm,
  look: BrowserLook,
  today: string
): FormCheck => {
  if (saved.onlyOnDay !== undefined && saved.onlyOnDay !== today) {
    return dayChanged;
  }
  const { elements } = look;
  const submit = numberOfSaved(saved.submit, elements);
  if (submit === undefined) {
    return { _tag: "Gone", missing: saved.submit.name };
  }
  const textField =
    saved.textField === undefined
      ? undefined
      : numberOfSaved(saved.textField, elements);
  const { facts, changes, missing } = factsNowOf(look, saved.facts);
  if (missing !== undefined) {
    return { _tag: "Gone", missing };
  }
  const result = prepareForm(
    {
      facts,
      submit,
      ...(textField === undefined ? {} : { textField }),
      ...(saved.laterQuote === undefined
        ? {}
        : { laterQuote: saved.laterQuote }),
    },
    {
      look,
      errand: saved.text === undefined ? {} : { text: saved.text },
      locale: saved.locale,
      today,
      path: saved.path,
      pathOnAddress: saved.linkKeepsChoices ? [] : saved.path,
      buttonThatNeedsData: saved.submit,
    }
  );
  if (result._tag === "Stopped") {
    return result;
  }
  if (result._tag === "Refused" || result.form.host !== saved.host) {
    return { _tag: "Gone" };
  }
  const { question } = saved;
  const form = {
    ...result.form,
    ...(question === undefined ? {} : { question }),
  };
  const allChanges = [
    ...changes,
    ...changesOfList(agreedTextsOf(saved), agreedTextsOf(form)),
  ];
  return allChanges.length === 0 && hasSameFields(saved, form)
    ? { _tag: "Same" }
    : { _tag: "Changed", form, changes: allChanges };
};
