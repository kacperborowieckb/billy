export const telegramTextLimit = 4096;

const cutPosition = (text: string, limit: number) => {
  const window = text.slice(0, limit);
  const lastBreak = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(" "));
  const cut = lastBreak > 0 ? lastBreak : limit;
  const splitsSurrogatePair = /[\uD800-\uDBFF]/u.test(text.charAt(cut - 1));
  return splitsSurrogatePair ? cut - 1 : cut;
};

const splitAtLimit = (text: string, limit: number): readonly string[] => {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    const cut = cutPosition(rest, limit);
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return [...parts, rest];
};

const hasText = (part: string) => part.trim().length > 0;

export const telegramParts = (
  text: string,
  limit = telegramTextLimit
): readonly string[] => splitAtLimit(text, limit).filter(hasText);

export const approvalNotSentStatus =
  "Cancelled: the reply did not send in full, so nothing waits for your Approval.";

export const statusLineSeparator = "\n\n";

export const approvalTextLimit =
  telegramTextLimit - statusLineSeparator.length - approvalNotSentStatus.length;
