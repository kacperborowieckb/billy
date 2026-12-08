export const everyLineOf = (lineCount: number) => 2 ** lineCount - 1;

export const selectsLine = (lineSelection: number, lineIndex: number) =>
  Math.floor(lineSelection / 2 ** lineIndex) % 2 === 1;

export const withLineToggled = (lineSelection: number, lineIndex: number) =>
  selectsLine(lineSelection, lineIndex)
    ? lineSelection - 2 ** lineIndex
    : lineSelection + 2 ** lineIndex;

export const selectedLineCountOf = (lineSelection: number, lineCount: number) =>
  Array.from({ length: lineCount }, (_, lineIndex) => lineIndex).filter(
    (lineIndex) => selectsLine(lineSelection, lineIndex)
  ).length;

export const isRunnableSelection = (lineSelection: number, lineCount: number) =>
  lineSelection > 0 && lineSelection <= everyLineOf(lineCount);

const selectionRadix = 16;

export const lineSelectionTextOf = (lineSelection: number) =>
  lineSelection.toString(selectionRadix);

export const lineSelectionOfText = (text: string) =>
  Number.parseInt(text, selectionRadix);
