import type { PersonalDataKind } from "../browser/personal-data.ts";

export const contactDetailNames = [
  "name",
  "email",
  "phone",
  "address",
] as const satisfies readonly PersonalDataKind[];

export type ContactDetailName = (typeof contactDetailNames)[number];

export const contactDetailWords = {
  name: "full name",
  email: "email address",
  phone: "phone number",
  address: "postal address",
} as const satisfies Record<ContactDetailName, string>;

export const contactDetailSources = ["owner_words", "profile"] as const;

export type ContactDetailSource = (typeof contactDetailSources)[number];
