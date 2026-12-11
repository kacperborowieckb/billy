import type { ExactValue, GrantBound } from "./grant-bound.ts";

const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const clockText = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

const exactValuesWords = (label: string, values: readonly ExactValue[]) =>
  values.length === 0
    ? `no ${label}`
    : `${label} ${[...new Set(values)].map(String).join(" or ")}`;

const boundWords = (bound: GrantBound) => {
  switch (bound._tag) {
    case "ExactValues": {
      return exactValuesWords(bound.label, bound.values);
    }
    case "NumberRange": {
      return bound.minimum === bound.maximum
        ? `${bound.label} ${bound.minimum}`
        : `${bound.label} ${bound.minimum} to ${bound.maximum}`;
    }
    case "Container": {
      return bound.id === null
        ? `default ${bound.label}`
        : `${bound.label} ${bound.id}`;
    }
    case "WeeklyTime": {
      const days = bound.days.map((day) => weekdayNames[day] ?? "").join(", ");
      return `${days} ${clockText(bound.fromMinute)}-${clockText(bound.toMinute)}`;
    }
    case "TimeAhead": {
      return `up to ${bound.maxDays} days ahead`;
    }
    default: {
      return bound satisfies never;
    }
  }
};

const withSameLabelMerged = (bounds: readonly GrantBound[]) => {
  const valuesOfLabel = new Map<string, ExactValue[]>();
  for (const bound of bounds) {
    if (bound._tag === "ExactValues") {
      valuesOfLabel.set(bound.label, [
        ...(valuesOfLabel.get(bound.label) ?? []),
        ...bound.values,
      ]);
    }
  }
  const shownLabels = new Set<string>();
  return bounds.flatMap((bound) => {
    if (bound._tag !== "ExactValues") {
      return [boundWords(bound)];
    }
    if (shownLabels.has(bound.label)) {
      return [];
    }
    shownLabels.add(bound.label);
    return [
      exactValuesWords(bound.label, valuesOfLabel.get(bound.label) ?? []),
    ];
  });
};

export const grantBoundsWords = (bounds: readonly GrantBound[]) =>
  withSameLabelMerged(bounds).join(", ");
