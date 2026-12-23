export const sortedUnique = (values: Iterable<string>) =>
  [...new Set(values)].toSorted();
