export const doneLabel = "Done";

const donePrefix = `${doneLabel}: `;

export const hasDonePrefix = (line: string) => line.startsWith(donePrefix);

export const withoutDonePrefix = (line: string) =>
  hasDonePrefix(line) ? line.slice(donePrefix.length) : line;
