import { Schema } from "effect";

import type { BrowserElement } from "../browser/browser-look.ts";
import { plainWordsOf } from "../browser/plain-words.ts";
import { contactDetailNames } from "../contact-details/contact-detail-names.ts";
import type { ContactDetailName } from "../contact-details/contact-detail-names.ts";
import { savedElementOf, SavedElementSchema } from "./saved-path.ts";

export const detailParts = ["whole", "first", "last"] as const;

export type DetailPart = (typeof detailParts)[number];

export const DetailFieldSchema = Schema.Struct({
  detail: Schema.Literals(contactDetailNames),
  part: Schema.Literals(detailParts),
  field: SavedElementSchema,
});

export type DetailField = typeof DetailFieldSchema.Type;

const lastNameWords =
  /\b(?:last|surname|family|nazwisko|nachname|familienname)\b/u;

const firstNameWords = /\b(?:first|given|forename|imie|vorname)\b/u;

const partOfName = (label: string): DetailPart => {
  const words = plainWordsOf(label);
  const isLast = lastNameWords.test(words);
  const isFirst = firstNameWords.test(words);
  if (isLast === isFirst) {
    return "whole";
  }
  return isLast ? "last" : "first";
};

export const detailOf = ({
  asksFor,
}: BrowserElement): ContactDetailName | undefined =>
  contactDetailNames.find((name) => name === asksFor);

export const fieldsForDetails = (form: readonly BrowserElement[]) => {
  const fields = form.filter((element) => detailOf(element) !== undefined);
  const required = fields.filter(({ isRequired }) => isRequired === true);
  return required.length === 0 ? fields : required;
};

export const detailFieldsOf = (
  form: readonly BrowserElement[],
  elements: readonly BrowserElement[]
): readonly DetailField[] =>
  fieldsForDetails(form).flatMap((element) => {
    const detail = detailOf(element);
    const field = savedElementOf(elements, element.number);
    return detail === undefined || field === undefined
      ? []
      : [
          {
            detail,
            part: detail === "name" ? partOfName(element.name) : "whole",
            field,
          },
        ];
  });

const mostFields: Readonly<Record<ContactDetailName, number>> = {
  name: 2,
  email: 2,
  phone: 1,
  address: 1,
};

export const canFill = (fields: readonly DetailField[]) =>
  fields.every(({ field }) => field.kind === "field") &&
  contactDetailNames.every((name) => {
    const parts = fields
      .filter(({ detail }) => detail === name)
      .map(({ part }) => part);
    return (
      parts.length <= mostFields[name] &&
      (name !== "name" ||
        parts.length < 2 ||
        (parts.includes("first") && parts.includes("last")))
    );
  });

export const partOfValue = (
  part: DetailPart,
  value: string
): string | undefined => {
  if (part === "whole") {
    return value;
  }
  const words = value.trim().split(/\s+/u);
  if (words.length < 2) {
    return undefined;
  }
  return part === "last" ? words.at(-1) : words.slice(0, -1).join(" ");
};
