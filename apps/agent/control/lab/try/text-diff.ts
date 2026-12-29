const contextLines = 3;

interface DiffLine {
  readonly sign: " " | "-" | "+";
  readonly text: string;
}

const commonLengthsOf = (old: readonly string[], next: readonly string[]) => {
  const width = next.length + 1;
  const lengths = new Uint32Array((old.length + 1) * width);
  const lengthAt = (row: number, column: number) =>
    lengths[row * width + column] ?? 0;
  for (let row = old.length - 1; row >= 0; row -= 1) {
    for (let column = next.length - 1; column >= 0; column -= 1) {
      lengths[row * width + column] =
        old[row] === next[column]
          ? lengthAt(row + 1, column + 1) + 1
          : Math.max(lengthAt(row + 1, column), lengthAt(row, column + 1));
    }
  }
  return lengthAt;
};

const diffLinesOf = (
  old: readonly string[],
  next: readonly string[]
): readonly DiffLine[] => {
  const commonLengthAt = commonLengthsOf(old, next);
  const lines: DiffLine[] = [];
  let row = 0;
  let column = 0;
  while (row < old.length || column < next.length) {
    const oldLine = old[row];
    const nextLine = next[column];
    if (oldLine !== undefined && oldLine === nextLine) {
      lines.push({ sign: " ", text: oldLine });
      row += 1;
      column += 1;
    } else if (
      oldLine !== undefined &&
      (nextLine === undefined ||
        commonLengthAt(row + 1, column) >= commonLengthAt(row, column + 1))
    ) {
      lines.push({ sign: "-", text: oldLine });
      row += 1;
    } else {
      lines.push({ sign: "+", text: nextLine ?? "" });
      column += 1;
    }
  }
  return lines;
};

const linesOf = (text: string) => (text === "" ? [] : text.split("\n"));

export const textDiffOf = (title: string, old: string, next: string) => {
  if (old === next) {
    return "";
  }
  const lines = diffLinesOf(linesOf(old), linesOf(next));
  const isNearChange = (index: number) =>
    lines
      .slice(Math.max(0, index - contextLines), index + contextLines + 1)
      .some(({ sign }) => sign !== " ");
  const shown = lines.flatMap(({ sign, text }, index) => {
    if (!isNearChange(index)) {
      return [];
    }
    const startsPart = index === 0 || !isNearChange(index - 1);
    return [...(startsPart ? ["@@"] : []), `${sign}${text}`];
  });
  return [`--- ${title}`, `+++ ${title}`, ...shown].join("\n");
};
