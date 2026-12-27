import { quotesNotUsableIn } from "../browser-task/page-quotes.ts";
import type { BrowserElement, BrowserLook } from "../browser/browser-look.ts";
import type { PersonalDataKind } from "../browser/personal-data.ts";
import { plainWordsOf } from "../browser/plain-words.ts";
import { contactDetailNames } from "../contact-details/contact-detail-names.ts";
import { pageHostOf } from "../page-read/page-url.ts";
import { isAtATimeWithNoDate } from "./day-words.ts";
import { detailFieldsOf, detailOf, fieldsForDetails } from "./detail-fields.ts";
import {
  conditionsBeside,
  datesBeside,
  termsBesideBoxes,
} from "./form-conditions.ts";
import { asksForDeposit, namesExtra, namesTerms } from "./form-words.ts";
import { choicesOf, choicesToCheck } from "./path-choices.ts";
import type {
  FormFact,
  FormStopReason,
  PreparedForm,
} from "./prepared-form.ts";
import { isSameSavedElement, savedElementOf } from "./saved-path.ts";
import type { SavedElement, SavedStep } from "./saved-path.ts";

export interface FormToPrepare {
  readonly facts: readonly FormFact[];
  readonly submit: number;
  readonly textField?: number;
  readonly laterQuote?: string;
}

export interface FormErrand {
  readonly text?: string;
}

export type PrepareResult =
  | { readonly _tag: "Prepared"; readonly form: PreparedForm }
  | { readonly _tag: "Refused"; readonly why: string }
  | { readonly _tag: "Stopped"; readonly reason: FormStopReason };

export interface FormSituation {
  readonly look: BrowserLook;
  readonly errand: FormErrand;
  readonly locale: string;
  readonly today: string;
  readonly path: readonly SavedStep[];
  readonly pathOnAddress: readonly SavedStep[];
  readonly buttonThatNeedsData: SavedElement | undefined;
}

const stopsOfKinds: Readonly<
  Partial<Record<PersonalDataKind, FormStopReason>>
> = {
  password: "asks_password",
  code: "asks_code",
  payment: "asks_payment",
  identity: "asks_identity",
};

const isSelected = ({ states }: BrowserElement) => states.includes("selected");

const formAround = (
  submit: BrowserElement,
  elements: readonly BrowserElement[]
) => {
  const own = elements.filter(({ form }) => form === submit.form);
  return submit.form !== undefined || own.some(({ kind }) => kind === "field")
    ? own
    : elements;
};

const refused = (why: string): PrepareResult => ({ _tag: "Refused", why });

const offersGuestForm = (form: readonly BrowserElement[]) => {
  const required = form.filter(({ isRequired }) => isRequired === true);
  const details = new Set(
    required.flatMap(({ asksFor }) =>
      contactDetailNames.filter((name) => name === asksFor)
    )
  );
  return (
    details.size > 1 && !required.some(({ asksFor }) => asksFor === "password")
  );
};

const stopOf = (
  look: BrowserLook,
  form: readonly BrowserElement[]
): FormStopReason | undefined => {
  const hasMarks = form.some(({ isRequired }) => isRequired === true);
  const isNeeded = ({ isRequired }: BrowserElement) =>
    !hasMarks || isRequired === true;
  const asked = form.flatMap((element) => {
    const reason =
      element.asksFor === undefined ? undefined : stopsOfKinds[element.asksFor];
    return reason !== undefined &&
      (reason !== "asks_identity" || isNeeded(element)) &&
      (reason !== "asks_password" || !offersGuestForm(form))
      ? [reason]
      : [];
  });
  if (asked[0] !== undefined) {
    return asked[0];
  }
  if (asksForDeposit(look.settledText)) {
    return "asks_payment";
  }
  if (look.asksHumanProof === true) {
    return "challenge";
  }
  return form.some(
    ({ kind, isRequired }) => kind === "file_upload" && isRequired === true
  )
    ? "uploads_file"
    : undefined;
};

export const factsNotShown = (
  { title, settledText }: Pick<BrowserLook, "title" | "settledText">,
  facts: readonly FormFact[]
) =>
  quotesNotUsableIn(
    { text: `${title}\n${settledText}`, elements: [] },
    facts.map(({ quote }) => quote)
  );

const notShownRefusal = (quotes: readonly string[]) =>
  `the page does not show these facts as chosen now: ${JSON.stringify(quotes)}. Text of a button, a link, or a box that is not selected is only an offer. Choose it first, or quote other text of the page that shows it.`;

const refusalOfSubmit = (
  submit: BrowserElement | undefined,
  form: readonly BrowserElement[],
  { look, buttonThatNeedsData }: FormSituation
) => {
  if (
    submit === undefined ||
    (submit.kind !== "button" && submit.kind !== "link")
  ) {
    return "submit must be the number of the button that does the last step.";
  }
  if (submit.tapReason === undefined) {
    return `the step ${JSON.stringify(submit.name)} is not the last one. Do it first.`;
  }
  const asksDetails = form.some(({ asksFor }) => asksFor !== undefined);
  return submit.tapReason === "unknown_effect" &&
    !asksDetails &&
    !isSameSavedElement(
      savedElementOf(look.elements, submit.number),
      buttonThatNeedsData
    )
    ? `code does not know that ${JSON.stringify(submit.name)} is the last step. Click it first: code stops each request with data while you do.`
    : undefined;
};

const detailsOf = (form: readonly BrowserElement[]) => {
  const asked = new Set(fieldsForDetails(form).map(detailOf));
  return contactDetailNames.filter((name) => asked.has(name));
};

const chosenIn = ({ value = "", options }: BrowserElement) =>
  options === undefined
    ? value.trim()
    : options
        .filter(({ states }) => states.includes("selected"))
        .map(({ name }) => name.trim())
        .join(", ");

const isSaidByFact = (value: string, facts: readonly FormFact[]) => {
  const words = plainWordsOf(value);
  return facts.some(({ quote }) => {
    const wordsOfFact = plainWordsOf(quote);
    return (
      wordsOfFact === words ||
      wordsOfFact.endsWith(` ${words}`) ||
      (` ${wordsOfFact} `.includes(` ${words} `) && /\p{Letter}/u.test(words))
    );
  });
};

const filledIn = (
  form: readonly BrowserElement[],
  facts: readonly FormFact[],
  textField: number | undefined
) =>
  form.flatMap((element) => {
    if (element.kind === "radio") {
      return isSelected(element) && !isSaidByFact(element.name, facts)
        ? [element.name]
        : [];
    }
    const isOwn =
      (element.kind === "field" || element.kind === "select") &&
      element.number !== textField &&
      detailOf(element) === undefined;
    const chosen = isOwn ? chosenIn(element) : "";
    return chosen === "" || isSaidByFact(chosen, facts)
      ? []
      : [`${element.name}: ${chosen}`];
  });

const isBox = ({ kind }: BrowserElement) => kind === "checkbox";

const agreesToTerms = ({ name, isRequired }: BrowserElement) =>
  isRequired === true || (namesTerms(name) && !namesExtra(name));

const namesOf = (elements: readonly BrowserElement[]) =>
  elements.map(({ name }) => name);

const refusalOfFacts = (
  {
    facts,
    laterQuote,
  }: {
    readonly facts: readonly FormFact[];
    readonly laterQuote: string | undefined;
  },
  { look, errand }: FormSituation
) => {
  const notShown = factsNotShown(look, facts);
  if (notShown.length > 0) {
    return notShownRefusal(notShown);
  }
  if (
    laterQuote !== undefined &&
    quotesNotUsableIn(look, [laterQuote]).length > 0
  ) {
    return "laterQuote is not in the page as it is now.";
  }
  return facts.length === 0 && errand.text === undefined
    ? "give the facts that the page shows: what the person gets, when, where, and for how much."
    : undefined;
};

const refusalOfTextField = (
  form: readonly BrowserElement[],
  field: BrowserElement | undefined,
  {
    textField,
    text,
  }: {
    readonly textField: number | undefined;
    readonly text: string | undefined;
  }
) => {
  if (text === undefined) {
    return;
  }
  if (field?.asksFor !== undefined) {
    return `the field ${textField} asks for something else than the text of the person. Leave textField out when no field is for a text.`;
  }
  return field?.kind !== "field" &&
    (textField !== undefined ||
      form.some(
        ({ tapReason, asksFor }) =>
          tapReason === "writes_text" && asksFor === undefined
      ))
    ? "the person has a text for this form. Give textField, the number of the field for it."
    : undefined;
};

export const prepareForm = (
  { facts, submit, textField, laterQuote }: FormToPrepare,
  situation: FormSituation
): PrepareResult => {
  const { look, errand, locale, path, today } = situation;
  const { elements, url } = look;
  const button = elements.find(({ number }) => number === submit);
  const form = button === undefined ? elements : formAround(button, elements);
  const stop = stopOf(look, form);
  if (stop !== undefined) {
    return { _tag: "Stopped", reason: stop };
  }
  const wrongSubmit = refusalOfSubmit(button, form, situation);
  const saved = savedElementOf(elements, submit);
  if (
    wrongSubmit !== undefined ||
    saved === undefined ||
    button === undefined
  ) {
    return refused(wrongSubmit ?? "submit is not on the page.");
  }
  const boxes = form.filter(isBox);
  const extras = boxes.filter(
    (box) => isSelected(box) && namesExtra(box.name) && !agreesToTerms(box)
  );
  if (extras.length > 0) {
    return refused(
      `these boxes are extras and must be off. Click them first: ${JSON.stringify(namesOf(extras))}`
    );
  }
  const field = form.find(({ number }) => number === textField);
  const wrongWords =
    refusalOfFacts({ facts, laterQuote }, situation) ??
    refusalOfTextField(form, field, { textField, text: errand.text });
  if (wrongWords !== undefined) {
    return refused(wrongWords);
  }
  const { text } = errand;
  const choices = choicesToCheck(path, facts);
  const filled = filledIn(form, facts, field?.number);
  const hasNoDate = isAtATimeWithNoDate({
    facts,
    choices: [...choicesOf(path).map(({ shown }) => shown), ...filled],
  });
  const termsOfPage = termsBesideBoxes(look, form, button);
  const savedField =
    text === undefined || textField === undefined
      ? undefined
      : savedElementOf(elements, textField);
  return {
    _tag: "Prepared",
    form: {
      url,
      host: pageHostOf(url),
      facts,
      options: namesOf(
        boxes.filter((box) => isSelected(box) && !agreesToTerms(box))
      ),
      details: detailsOf(form),
      detailFields: detailFieldsOf(form, elements),
      filled,
      openFields: namesOf(
        form.filter(
          (element) =>
            (element.kind === "field" || element.kind === "select") &&
            element.isRequired === true &&
            element.asksFor === undefined &&
            element.number !== field?.number &&
            chosenIn(element) === ""
        )
      ),
      ...(text === undefined ? {} : { text }),
      ...(savedField === undefined ? {} : { textField: savedField }),
      terms: namesOf(boxes.filter(agreesToTerms)),
      termsByTheTap: termsOfPage.byTheTap,
      unnamedTerms: termsOfPage.unnamed,
      conditions: [
        ...new Set([
          ...(hasNoDate ? datesBeside(look.settledText) : []),
          ...conditionsBeside(look.settledText, facts),
        ]),
      ],
      ...(laterQuote === undefined ? {} : { laterQuote }),
      choicesToCheck: choices.map(({ shown }) => shown),
      hasUnclearChoice: choices.some(({ isClear }) => !isClear),
      ...(hasNoDate ? { onlyOnDay: today } : {}),
      linkKeepsChoices: choicesOf(situation.pathOnAddress).length === 0,
      locale,
      submit: saved,
      path,
    },
  };
};
