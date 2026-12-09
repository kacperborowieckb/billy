export const maxFilePartCharacters = 8000;

const highSurrogate = /[\uD800-\uDBFF]$/u;

const partEndOf = (text: string) => {
  if (text.length <= maxFilePartCharacters) {
    return text.length;
  }
  const head = text.slice(0, maxFilePartCharacters);
  const lineEnd = head.lastIndexOf("\n") + 1;
  if (lineEnd > maxFilePartCharacters / 2) {
    return lineEnd;
  }
  return highSurrogate.test(head) ? head.length - 1 : head.length;
};

export const filePartsOf = (text: string): readonly string[] => {
  const parts: string[] = [];
  let rest = text;
  while (rest !== "") {
    const end = partEndOf(rest);
    parts.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return parts;
};

export const isLongExtract = (text: string) =>
  text.length > maxFilePartCharacters;
