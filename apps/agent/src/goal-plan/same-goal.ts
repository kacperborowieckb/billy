const comparableGoal = (goal: string) =>
  ` ${(
    goal
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  ).join(" ")} `;

export const isSameGoal = (first: string, second: string) =>
  comparableGoal(first) === comparableGoal(second);

export const namesSameGoal = (first: string, second: string) => {
  const one = comparableGoal(first);
  const other = comparableGoal(second);
  return one.includes(other) || other.includes(one);
};
