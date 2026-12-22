import { fakeGmailOwner } from "./fake-gmail-inbox.ts";
import type { FakeMail, FakeMailAddress } from "./fake-gmail-inbox.ts";

export class FakeGmailQueryUnsupportedError extends Error {
  override readonly name = "FakeGmailQueryUnsupportedError";
}

type MailTest = (mail: FakeMail) => boolean;

type SearchOperator = (value: string, nowMillis: number) => MailTest;

const tokenPattern =
  /(?<negated>-)?(?:(?<operator>[a-z_]+):)?(?:(?<open>[({])|"(?<phrase>[^"]*)"|(?<word>[^\s"(){}]+))|(?<close>[)}])/giu;

const includesText = (text: string, wanted: string) =>
  text.toLowerCase().includes(wanted.toLowerCase());

const names = (addresses: readonly FakeMailAddress[], wanted: string) =>
  addresses.some(({ name, address }) =>
    wanted.toLowerCase() === "me"
      ? address === fakeGmailOwner.address
      : includesText(`${name} ${address}`, wanted)
  );

const hasLabel = ({ labelIds }: FakeMail, label: string) =>
  labelIds.includes(label.toUpperCase());

const secondsPattern = /^\d{9,}$/u;

const dayPattern = /^(?<year>\d{4})[/-](?<month>\d{1,2})[/-](?<day>\d{1,2})$/u;

const instantOf = (value: string) => {
  if (secondsPattern.test(value)) {
    return Number(value) * 1000;
  }
  const { year, month, day } = dayPattern.exec(value)?.groups ?? {};
  if (year === undefined || month === undefined || day === undefined) {
    throw new FakeGmailQueryUnsupportedError(value);
  }
  return Date.UTC(Number(year), Number(month) - 1, Number(day));
};

const hourMillis = 60 * 60 * 1000;

const ageUnitMillis: Readonly<Record<string, number>> = {
  h: hourMillis,
  d: 24 * hourMillis,
  m: 30 * 24 * hourMillis,
  y: 365 * 24 * hourMillis,
};

const agePattern = /^(?<count>\d+)(?<unit>[hdmy])$/u;

const ageMillisOf = (value: string) => {
  const { count, unit } = agePattern.exec(value)?.groups ?? {};
  const unitMillis = unit === undefined ? undefined : ageUnitMillis[unit];
  if (unitMillis === undefined) {
    throw new FakeGmailQueryUnsupportedError(value);
  }
  return Number(count) * unitMillis;
};

const sentFrom =
  (instant: number): MailTest =>
  (mail) =>
    Date.parse(mail.date) >= instant;

const sentBefore =
  (instant: number): MailTest =>
  (mail) =>
    Date.parse(mail.date) < instant;

const after: SearchOperator = (value) => sentFrom(instantOf(value));

const before: SearchOperator = (value) => sentBefore(instantOf(value));

const operators: Readonly<Record<string, SearchOperator>> = {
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
  has: (value) => {
    if (value !== "attachment") {
      throw new FakeGmailQueryUnsupportedError(`has:${value}`);
    }
    return (mail) => (mail.attachments ?? []).length > 0;
  },
  after,
  newer: after,
  before,
  older: before,
  newer_than: (value, nowMillis) => sentFrom(nowMillis - ageMillisOf(value)),
  older_than: (value, nowMillis) => sentBefore(nowMillis - ageMillisOf(value)),
};

const wordTest =
  (wanted: string): MailTest =>
  ({ from, subject, body }) =>
    includesText(`${from.name} ${from.address} ${subject} ${body}`, wanted);

const termTest = (
  operator: string | undefined,
  wanted: string,
  nowMillis: number
): MailTest => {
  if (operator === undefined) {
    if (wanted === "AROUND") {
      throw new FakeGmailQueryUnsupportedError(wanted);
    }
    return wordTest(wanted);
  }
  const makeTest = Object.entries(operators).find(
    ([name]) => name === operator
  )?.[1];
  if (makeTest === undefined) {
    throw new FakeGmailQueryUnsupportedError(`${operator}:`);
  }
  return makeTest(wanted, nowMillis);
};

const anyOf =
  (tests: readonly MailTest[]): MailTest =>
  (mail) =>
    tests.some((matches) => matches(mail));

const allOf =
  (tests: readonly MailTest[]): MailTest =>
  (mail) =>
    tests.every((matches) => matches(mail));

interface OpenGroup {
  readonly closedBy: ")" | "}" | undefined;
  readonly operator: string | undefined;
}

type SearchToken = Readonly<Record<string, string | undefined>>;

const tokensOf = (query: string): readonly SearchToken[] => {
  if (query.split('"').length % 2 === 0) {
    throw new FakeGmailQueryUnsupportedError(query);
  }
  return [...query.matchAll(tokenPattern)].map(({ groups }) => groups ?? {});
};

const asksForTrash = ({ operator, word }: SearchToken) =>
  operator?.toLowerCase() === "in" &&
  ["trash", "anywhere"].includes(word?.toLowerCase() ?? "");

const queryTestOf = (
  tokens: readonly SearchToken[],
  nowMillis: number
): MailTest => {
  let position = 0;

  const groupTest = ({ closedBy, operator }: OpenGroup): MailTest => {
    const alternatives: MailTest[][] = [];
    let joinsPrevious = false;
    const add = (test: MailTest) => {
      const previous = alternatives.at(-1);
      if (joinsPrevious && previous !== undefined) {
        previous.push(test);
      } else {
        alternatives.push([test]);
      }
      joinsPrevious = false;
    };
    while (position < tokens.length) {
      const token = tokens[position] ?? {};
      position += 1;
      if (token["close"] !== undefined) {
        if (token["close"] !== closedBy) {
          throw new FakeGmailQueryUnsupportedError(token["close"]);
        }
        const parts = alternatives.map(anyOf);
        return closedBy === "}" ? anyOf(parts) : allOf(parts);
      }
      const ownOperator = token["operator"]?.toLowerCase() ?? operator;
      if (token["word"] === "OR" && token["operator"] === undefined) {
        joinsPrevious = true;
      } else if (token["word"] !== "AND" || token["operator"] !== undefined) {
        const matches =
          token["open"] === undefined
            ? termTest(
                ownOperator,
                token["phrase"] ?? token["word"] ?? "",
                nowMillis
              )
            : groupTest({
                closedBy: token["open"] === "{" ? "}" : ")",
                operator: ownOperator,
              });
        add(
          token["negated"] === undefined ? matches : (mail) => !matches(mail)
        );
      }
    }
    if (closedBy !== undefined) {
      throw new FakeGmailQueryUnsupportedError(`no ${closedBy}`);
    }
    return allOf(alternatives.map(anyOf));
  };

  return groupTest({ closedBy: undefined, operator: undefined });
};

export const mailSearchOf = (
  query: string,
  nowMillis = Date.now()
): MailTest => {
  const tokens = tokensOf(query);
  const matchesQuery = queryTestOf(tokens, nowMillis);
  const showsTrash = tokens.some(asksForTrash);
  return (mail) =>
    (showsTrash || !hasLabel(mail, "trash")) && matchesQuery(mail);
};
