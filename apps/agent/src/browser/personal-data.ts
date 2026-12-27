import { plainWordsOf } from "./plain-words.ts";

export const personalDataKinds = [
  "password",
  "code",
  "payment",
  "name",
  "email",
  "phone",
  "address",
  "identity",
] as const;

export type PersonalDataKind = (typeof personalDataKinds)[number];

export interface FieldTraits {
  readonly type?: string | undefined;
  readonly autocomplete?: string | undefined;
  readonly role?: string | undefined;
  readonly words: readonly (string | undefined)[];
}

const kindsOfTypes: Readonly<Record<string, PersonalDataKind>> = {
  password: "password",
  email: "email",
  tel: "phone",
};

const kindsOfAutocomplete: Readonly<Record<string, PersonalDataKind>> = {
  "current-password": "password",
  "new-password": "password",
  "one-time-code": "code",
  name: "name",
  "given-name": "name",
  "additional-name": "name",
  "family-name": "name",
  username: "name",
  email: "email",
  "street-address": "address",
  "address-line1": "address",
  "address-line2": "address",
  "address-line3": "address",
  "postal-code": "address",
  bday: "identity",
};

const alwaysPersonalWords: readonly (readonly [PersonalDataKind, RegExp])[] = [
  [
    "password",
    /\b(?:password|passwd|passcode|haslo|passwort|mot de passe|contrasena)\b/u,
  ],
  [
    "code",
    /\b(?:kod (?:sms|z sms\w*|weryfikacyjny|potwierdzajacy|jednorazowy)|(?:sms|verification|one ?time|confirmation) code|code (?:from|in|by) (?:the |your )?(?:sms|text|e ?mail)|(?:bestatigungs|sms|verifizierungs) ?code)\b/u,
  ],
  [
    "payment",
    /\b(?:card (?:number|no)|cardnumber|cvv|cvc|credit card|debit card|iban|account number|numer (?:karty|konta|rachunku)|kod cvv|kartennummer)\b/u,
  ],
  [
    "identity",
    /\b(?:pesel|passport (?:number|no)|numer (?:paszportu|dowodu)|id (?:card|number)|national id|personalausweis|ausweisnummer|reisepass|social security|ssn|date of birth|birth ?da(?:te|y)|data urodzenia|geburtsdatum|geburtstag)\b/u,
  ],
  ["email", /\b(?:e ?mail|courriel|correo electronico)\b/u],
  [
    "phone",
    /\b(?:phone|telephone|mobile number|cell number|tel|telefon|telefonu|telefonnummer|numer komorkowy|komorka)\b/u,
  ],
];

const personalWordsOutsideSearch: readonly (readonly [
  PersonalDataKind,
  RegExp,
])[] = [
  [
    "name",
    /^name$|\b(?:first name|last name|full name|given name|family name|your name|firstname|lastname|fullname|surname|username|imie|nazwisko|vorname|nachname|prenom|apellidos?)\b/u,
  ],
  [
    "address",
    /\b(?:address|street|adres|ulica|post ?code|postal code|zip(?: code)?|kod pocztowy|adresse|strasse|postleitzahl|direccion)\b/u,
  ],
];

const searchWords =
  /^(?:q|query)$|\b(?:search|szukaj|wyszukaj|suche|recherche|buscar)\b/u;

export const searchesWith = (words: readonly string[]) =>
  words.some((text) => searchWords.test(plainWordsOf(text)));

const kindOfAutocomplete = (autocomplete: string) =>
  autocomplete
    .toLowerCase()
    .split(/\s+/u)
    .map((token): PersonalDataKind | undefined => {
      if (token.startsWith("cc-")) {
        return "payment";
      }
      return token.startsWith("tel") ? "phone" : kindsOfAutocomplete[token];
    })
    .find((kind) => kind !== undefined);

export const isSecret = (kind: PersonalDataKind | undefined) =>
  kind === "password" || kind === "code";

export const personalDataOf = ({
  type = "",
  autocomplete = "",
  role = "",
  words,
}: FieldTraits): PersonalDataKind | undefined => {
  const stated =
    kindsOfTypes[type.toLowerCase()] ?? kindOfAutocomplete(autocomplete);
  if (stated !== undefined) {
    return stated;
  }
  const texts = words
    .filter((text) => text !== undefined)
    .map((text) => plainWordsOf(text));
  const isSearch =
    type.toLowerCase() === "search" ||
    role === "searchbox" ||
    texts.some((text) => searchWords.test(text));
  const rules = isSearch
    ? alwaysPersonalWords
    : [...alwaysPersonalWords, ...personalWordsOutsideSearch];
  return rules.find(([, pattern]) =>
    texts.some((text) => pattern.test(text))
  )?.[0];
};
