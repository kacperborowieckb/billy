import { contactDetailWords } from "../contact-details/contact-detail-names.ts";
import type { ContactDetail } from "../contact-details/contact-details.ts";
import { partOfValue } from "../prepared-form/detail-fields.ts";
import type { DetailField } from "../prepared-form/detail-fields.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import type { SavedElement } from "../prepared-form/saved-path.ts";

export interface ValueToSend {
  readonly words: string;
  readonly field: SavedElement;
  readonly value: string;
  readonly isPhone: boolean;
}

const wordsOf = ({ detail, part }: DetailField) => {
  if (part === "whole") {
    return contactDetailWords[detail];
  }
  return part === "first" ? "first name" : "last name";
};

export const valuesToSend = (
  { detailFields }: Pick<PreparedForm, "detailFields">,
  details: readonly ContactDetail[]
): readonly ValueToSend[] | undefined => {
  const values = detailFields.map((field) => {
    const detail = details.find(({ name }) => name === field.detail);
    const value =
      detail === undefined ? undefined : partOfValue(field.part, detail.value);
    return value === undefined
      ? undefined
      : {
          words: wordsOf(field),
          field: field.field,
          value,
          isPhone: field.detail === "phone",
        };
  });
  return values.every((value) => value !== undefined) ? values : undefined;
};
