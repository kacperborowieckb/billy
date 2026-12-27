import type { BrowserElement, BrowserLook } from "../browser/browser-look.ts";
import { plainWordsOf } from "../browser/plain-words.ts";
import { isAtHost } from "../browser/send-gate.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import {
  isSameSavedElement,
  numberOfSaved,
  savedElementOf,
} from "../prepared-form/saved-path.ts";
import type { SavedElement } from "../prepared-form/saved-path.ts";

export type CodeStop = "signs_in" | "cannot_enter";

export type CodeStep =
  | {
      readonly _tag: "CodePage";
      readonly field: SavedElement;
      readonly submit: SavedElement;
    }
  | { readonly _tag: "CodeNotEntered"; readonly why: CodeStop };

const codeName =
  /^(?:(?:enter|type|your|the|wpisz|podaj|geben sie|ihr) )*(?:code|kod|pin|otp)$/u;

const sentCode =
  /\b(?:sent|texted|sms|wyslal\w*|wyslan\w*|gesendet|geschickt)\b/u;

const signsIn =
  /\b(?:sign(?:ed|ing)? (?:in|up|on)|log(?:ged|ging)? (?:in|into|on)|login|signin|signup|password|accounts?|register|members?(?:hip)?|(?:za|wy)?log(?:uj\w*|owa\w*)|haslo|\w*konto|kont(?:a|em|u|cie)|zarejestruj\w*|anmeld\w*|angemeldet|einlogg\w*|eingeloggt|passwort|konten|registrier\w*)\b/u;

const confirmsCode =
  /\b(?:confirm|verify|submit|continue|next|finish|send code|ok|done|potwierdz|zatwierdz|zweryfikuj|sprawdz|dalej|kontynuuj|zakoncz|bestatigen|prufen|weiter|absenden)\b/u;

const doesOtherThing =
  /\b(?:resend|again|new code|another|didn t|not (?:get|receive)|change|edit|cancel|back|close|call|ponownie|nowy kod|nie (?:dostal\w*|otrzymal\w*)|zmien|popraw|anuluj|wroc|wstecz|zamknij|zadzwon|erneut|neuen|nicht erhalten|andern|abbrechen|zuruck|schliessen)\b/u;

const stopsCode: ReadonlySet<string> = new Set([
  "password",
  "payment",
  "identity",
]);

const plainNameOf = ({ name }: BrowserElement) => plainWordsOf(name);

export const codeFieldsOf = ({ elements, title, text }: BrowserLook) => {
  const saysSent = sentCode.test(plainWordsOf(`${title}\n${text}`));
  return elements.filter(
    (element) =>
      element.kind === "field" &&
      (element.asksFor === "code" ||
        (element.asksFor === undefined &&
          saysSent &&
          codeName.test(plainNameOf(element))))
  );
};

const linesOf = ({ title, text }: BrowserLook) =>
  `${title}\n${text}`.split("\n").map(plainWordsOf);

const freshWordsOf = (look: BrowserLook, before: BrowserLook) => {
  const known = new Set([
    ...linesOf(before),
    ...look.elements.filter(({ kind }) => kind === "link").map(plainNameOf),
  ]);
  return linesOf(look).filter((line) => !known.has(line));
};

const newButtonNamesOf = (look: BrowserLook, before: BrowserLook) => {
  const known = new Set(before.elements.map(plainNameOf));
  return look.elements
    .filter(({ kind }) => kind === "button")
    .map(plainNameOf)
    .filter((name) => !known.has(name));
};

const buttonsFor = (
  field: BrowserElement,
  { elements }: BrowserLook,
  before: BrowserLook
) => {
  const buttons = elements.filter(
    (element) =>
      element.kind === "button" && !doesOtherThing.test(plainNameOf(element))
  );
  if (field.form !== undefined) {
    return buttons.filter(({ form }) => form === field.form);
  }
  const known = new Set(before.elements.map(plainNameOf));
  return buttons.filter(
    (element) =>
      !known.has(plainNameOf(element)) &&
      confirmsCode.test(plainNameOf(element))
  );
};

const onlyOne = (buttons: readonly BrowserElement[]) => {
  const confirming =
    buttons.length > 1
      ? buttons.filter((button) => confirmsCode.test(plainNameOf(button)))
      : buttons;
  return confirming.length === 1 ? confirming[0] : undefined;
};

const stillShowsForm = (
  { detailFields, textField }: PreparedForm,
  { elements }: BrowserLook
) =>
  [
    ...detailFields.map(({ field }) => field),
    ...(textField === undefined ? [] : [textField]),
  ].some((field) => numberOfSaved(field, elements) !== undefined);

const isOnSiteOf = ({ host, url }: PreparedForm, look: BrowserLook) =>
  isAtHost(look.url, host) || isAtHost(look.url, new URL(url).hostname);

const notEntered = (why: CodeStop): CodeStep => ({
  _tag: "CodeNotEntered",
  why,
});

export const codeStepOn = (
  look: BrowserLook,
  before: BrowserLook,
  form: PreparedForm
): CodeStep => {
  const [field, ...otherFields] = codeFieldsOf(look);
  if (field === undefined || otherFields.length > 0) {
    return notEntered("cannot_enter");
  }
  const button = onlyOne(buttonsFor(field, look, before));
  const words = [
    ...freshWordsOf(look, before),
    ...newButtonNamesOf(look, before),
    ...(button === undefined ? [] : [plainNameOf(button)]),
  ];
  const asksPassword = look.elements.some(
    ({ asksFor }) => asksFor === "password"
  );
  if (asksPassword || words.some((line) => signsIn.test(line))) {
    return notEntered("signs_in");
  }
  const savedField = savedElementOf(look.elements, field.number);
  const submit = button && savedElementOf(look.elements, button.number);
  if (
    savedField === undefined ||
    submit === undefined ||
    !isOnSiteOf(form, look) ||
    look.elements.some(({ asksFor = "" }) => stopsCode.has(asksFor)) ||
    (isSameSavedElement(submit, form.submit) && stillShowsForm(form, look))
  ) {
    return notEntered("cannot_enter");
  }
  return { _tag: "CodePage", field: savedField, submit };
};
