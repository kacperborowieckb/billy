const wordsOfGoal = (goal: string): readonly string[] =>
  goal
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

const comparableGoal = (goal: string) => ` ${wordsOfGoal(goal).join(" ")} `;

export const textNamesGoal = (text: string, goal: string) =>
  wordsOfGoal(goal).length > 0 &&
  comparableGoal(text).includes(comparableGoal(goal));

export const isSameGoal = (first: string, second: string) =>
  comparableGoal(first) === comparableGoal(second);

export const namesSameGoal = (first: string, second: string) => {
  const one = comparableGoal(first);
  const other = comparableGoal(second);
  return one.includes(other) || other.includes(one);
};
