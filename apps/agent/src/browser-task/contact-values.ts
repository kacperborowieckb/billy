const emailPattern = /[^\s@/]+@[^\s@/]+\.[^\s@/]+/u;

const internationalPhonePattern =
  /(?:\+|\b00)[ ()./-]*\d(?:[ ()./-]*\d){6,14}/u;

const datePattern = /\b\d{1,4}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/gu;

const phonePattern = /(?<!\d)\d(?:[ ()./-]*\d){8,11}(?!\d)/u;

const holdsEmail = (text: string) => emailPattern.test(text);

const holdsPhone = (text: string) =>
  internationalPhonePattern.test(text) ||
  phonePattern.test(text.replaceAll(datePattern, "|"));

export const holdsContactValue = (text: string) =>
  holdsEmail(text) || holdsPhone(text);

const decodedUrlOf = (url: string) => {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
};

export const urlHoldsEmail = (url: string) => holdsEmail(decodedUrlOf(url));
