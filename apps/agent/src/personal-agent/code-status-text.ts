export const codeStatusOpening =
  "(Card status that code wrote, not the Owner and not you:";

export const codeStatusTextOf = (entry: string) =>
  `${codeStatusOpening} ${entry})`;

const writtenOpening = /\(Card status that code wrote[^:\n]*:/u;

const startsWithWord = /^[\p{L}\p{N}]/u;

const lineEndOf = (text: string) => {
  const end = text.indexOf("\n");
  return end === -1 ? text.length : end;
};

const statusLengthOf = (text: string) => {
  let depth = 0;
  for (const { index, 0: parenthesis } of text.matchAll(/[()]/gu)) {
    depth += parenthesis === "(" ? 1 : -1;
    if (depth === 0) {
      return index + 1;
    }
  }
  return lineEndOf(text);
};

const joined = (before: string, after: string) =>
  before !== "" && startsWithWord.test(after)
    ? `${before} ${after}`
    : `${before}${after}`;

export const withoutCodeStatuses = (text: string): string => {
  const start = text.search(writtenOpening);
  if (start === -1) {
    return text;
  }
  const status = text.slice(start);
  return withoutCodeStatuses(
    joined(text.slice(0, start).trimEnd(), status.slice(statusLengthOf(status)))
  ).trim();
};
