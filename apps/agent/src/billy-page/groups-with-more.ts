import type { GroupValue, MetricAnswer } from "../routine/metric-answer.ts";
import { inGroupOrder } from "../routine/metric-groups.ts";
import type { MetricGroupBy } from "../routine/metric.ts";

export interface MoreValues {
  readonly key: string;
  readonly answer: MetricAnswer;
}

const groupsOf = ({ result }: MetricAnswer): readonly GroupValue[] =>
  "groups" in result ? result.groups : [];

const byGroup = (answer: MetricAnswer) =>
  new Map(groupsOf(answer).map((item) => [item.group, item]));

export const withMoreInEachGroup = (
  answer: MetricAnswer,
  groupBy: MetricGroupBy,
  more: readonly MoreValues[]
) => {
  const first = byGroup(answer);
  const others = more.map(({ key, answer: other }) => ({
    key,
    values: byGroup(other),
  }));
  const groups = inGroupOrder(groupBy, [
    ...new Set([
      ...first.keys(),
      ...others.flatMap(({ values }) => [...values.keys()]),
    ]),
  ]);
  return {
    ...answer,
    result: {
      groups: groups.map((group) => ({
        ...(first.get(group) ?? { group, value: null, rows: 0 }),
        ...Object.fromEntries(
          others.map(({ key, values }) => [
            key,
            values.get(group)?.value ?? null,
          ])
        ),
      })),
    },
  };
};
