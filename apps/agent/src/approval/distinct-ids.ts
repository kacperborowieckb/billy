export const distinctIdsOf = (
  one: string | undefined,
  several: readonly string[] = []
): readonly string[] => [
  ...new Set([...(one === undefined ? [] : [one]), ...several]),
];

export const namesSeveral = (
  one: string | undefined,
  several?: readonly string[]
) => distinctIdsOf(one, several).length > 1;
