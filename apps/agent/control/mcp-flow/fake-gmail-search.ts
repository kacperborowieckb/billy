import type { FakeMail, FakeMailAddress } from "./fake-gmail-inbox.ts";

export class FakeGmailQueryUnsupportedError extends Error {
  override readonly name = "FakeGmailQueryUnsupportedError";
}

type MailTest = (mail: FakeMail) => boolean;

const termPattern =
  /(?<negated>-?)(?:(?<operator>[a-z_]+):)?(?:"(?<phrase>[^"]*)"|(?<word>[^\s"]+))/giu;

const includesText = (text: string, wanted: string) =>
  text.toLowerCase().includes(wanted.toLowerCase());

const names = (addresses: readonly FakeMailAddress[], wanted: string) =>
  addresses.some(({ name, address }) =>
    includesText(`${name} ${address}`, wanted)
  );

const hasLabel = ({ labelIds }: FakeMail, label: string) =>
  labelIds.includes(label.toUpperCase());

const startOfDay = (day: string) =>
  Date.parse(`${day.replaceAll("/", "-")}T00:00:00Z`);

const operators: Readonly<Record<string, (value: string) => MailTest>> = {
  from: (value) => (mail) => names([mail.from], value),
  to: (value) => (mail) => names(mail.to, value),
  cc: (value) => (mail) => names(mail.cc ?? [], value),
  subject: (value) => (mail) => includesText(mail.subject, value),
  in: (value) => (mail) => value === "anywhere" || hasLabel(mail, value),
  label: (value) => (mail) => hasLabel(mail, value),
  is: (value) => (mail) =>
    value === "read" ? !hasLabel(mail, "unread") : hasLabel(mail, value),
  category: (value) => (mail) =>
    hasLabel(
      mail,
      `category_${value.toLowerCase() === "primary" ? "personal" : value}`
    ),
  has: (value) => (mail) =>
    value === "attachment" && (mail.attachments ?? []).length > 0,
  after: (value) => (mail) => Date.parse(mail.date) >= startOfDay(value),
  before: (value) => (mail) => Date.parse(mail.date) < startOfDay(value),
};

const wordTest =
  (wanted: string): MailTest =>
  ({ from, subject, body }) =>
    includesText(`${from.name} ${from.address} ${subject} ${body}`, wanted);

const testOf = ({ groups }: RegExpMatchArray): MailTest => {
  const operator = groups?.["operator"]?.toLowerCase();
  const wanted = groups?.["phrase"] ?? groups?.["word"] ?? "";
  if (operator === undefined && /^(?:OR|AND|AROUND)$|[(){}]/u.test(wanted)) {
    throw new FakeGmailQueryUnsupportedError(wanted);
  }
  const makeTest =
    operator === undefined
      ? wordTest
      : Object.entries(operators).find(([name]) => name === operator)?.[1];
  if (makeTest === undefined) {
    throw new FakeGmailQueryUnsupportedError(`${operator}:`);
  }
  const matches = makeTest(wanted);
  return groups?.["negated"] === "-" ? (mail) => !matches(mail) : matches;
};

export const mailSearchOf = (query: string): MailTest => {
  const tests = [...query.matchAll(termPattern)].map(testOf);
  const showsTrash = /(?:^|\s)in:(?:trash|anywhere)\b/iu.test(query);
  return (mail) =>
    (showsTrash || !hasLabel(mail, "trash")) &&
    tests.every((matches) => matches(mail));
};
