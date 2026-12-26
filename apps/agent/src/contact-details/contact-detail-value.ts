import type { ContactDetailName } from "./contact-detail-names.ts";

const fewestPhoneDigits = 7;

const mostPhoneDigits = 15;

const digitsOf = (text: string) => text.replaceAll(/\D/gu, "");

const isPhoneNumber = (value: string) => {
  const { length } = digitsOf(value);
  return (
    /^\+?[\d\s().\-/]+$/u.test(value) &&
    length >= fewestPhoneDigits &&
    length <= mostPhoneDigits
  );
};

const isEmailAddress = (value: string) =>
  /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/u.test(value);

const isPersonName = (value: string) =>
  /^\p{L}[\p{L}\p{M}\p{N}\s.,'’-]*$/u.test(value) && !value.includes("\n");

const isPostalAddress = (value: string) =>
  /\p{L}/u.test(value) && /\s/u.test(value) && !value.includes("@");

const hasShapeOf: Readonly<
  Record<ContactDetailName, (value: string) => boolean>
> = {
  name: isPersonName,
  email: isEmailAddress,
  phone: isPhoneNumber,
  address: isPostalAddress,
};

export const isValueOfContactDetail = (
  name: ContactDetailName,
  value: string
) => hasShapeOf[name](value);
