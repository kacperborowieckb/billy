import { Effect, Result } from "effect";

import type { Notes } from "../notes/notes.ts";
import { defaultSearchLimit } from "../notes/search-notes-tool.ts";
import { fieldKeysOf, parseExpression } from "../routine/derived-expression.ts";
import type { Expression } from "../routine/derived-expression.ts";
import type { QueryAtMaking } from "./page-query.ts";
import { refused } from "./page-refused.ts";

type Place = "term" | "factor";

interface TypedNumber {
  readonly value: number;
  readonly place: Place;
}

const typedNumbersIn = (
  expression: Expression,
  place: Place = "term"
): readonly TypedNumber[] => {
  switch (expression._tag) {
    case "Constant": {
      return [{ value: expression.value, place }];
    }
    case "Field": {
      return [];
    }
    case "Operation": {
      const { operator, left, right } = expression;
      const placeOfOperator =
        operator === "+" || operator === "-" ? "term" : "factor";
      const placeOfParts =
        fieldKeysOf(expression).length === 0 ? place : placeOfOperator;
      return [left, right].flatMap((part) =>
        typedNumbersIn(part, placeOfParts)
      );
    }
    case "Formula": {
      return [expression.weight, expression.reps].flatMap((part) =>
        typedNumbersIn(part, "factor")
      );
    }
    default: {
      return expression satisfies never;
    }
  }
};

const neutralNumbers: ReadonlySet<number> = new Set([0, 1]);

const unitFactors: ReadonlySet<number> = new Set([
  7, 24, 60, 100, 1000, 1440, 3600, 86_400,
]);

const temperatureOffsets: ReadonlySet<number> = new Set([32, 273.15]);

const isSmallCount = (value: number) => Number.isInteger(value) && value < 10;

const isUsualFactor = (value: number) =>
  unitFactors.has(value) || isSmallCount(value);

const isTypedTarget = (
  { value, place }: TypedNumber,
  numbersOfRecords: ReadonlySet<number>
) => {
  if (
    neutralNumbers.has(value) ||
    (place === "factor" && isUsualFactor(value))
  ) {
    return false;
  }
  return (
    numbersOfRecords.has(value) ||
    (place === "term" &&
      !unitFactors.has(value) &&
      !temperatureOffsets.has(value))
  );
};

const writtenNumber = /\d+(?:[.,]\d+)*/gu;

export const numbersInWords = (words: string): ReadonlySet<number> =>
  new Set(
    (words.match(writtenNumber) ?? []).flatMap((written) => [
      Number(written.replace(",", ".")),
      Number(written.replaceAll(",", "")),
    ])
  );

export const typedTargetsIn = (
  expression: string,
  numbersOfRecords: ReadonlySet<number>
): readonly number[] =>
  Result.match(parseExpression(expression), {
    onFailure: () => [],
    onSuccess: (parsed) => [
      ...new Set(
        typedNumbersIn(parsed)
          .filter((number) => isTypedTarget(number, numbersOfRecords))
          .map(({ value }) => value)
      ),
    ],
  });

export const typedTargetsMessageOf = (
  name: string,
  targets: readonly number[]
) =>
  `An expression in the query of the source ${name} holds numbers that you typed: ${targets.join(", ")}. A typed target stays old when its record changes. Keep the query for what the Owner did, and read the target in a source of the kind script, such as from the words of a Note from api.notes. For the difference of both, read the entries and the Note in one Script. When only the Owner's message holds the number, save it in a Note first. A unit conversion, such as / 60, can stay.`;

export const refuseTypedTargets = Effect.fnUntraced(
  function* refuseTypedTargets(
    notes: Pick<Notes["Service"], "search">,
    { name, query: { derived = [] } }: Pick<QueryAtMaking, "name" | "query">,
    request: string
  ) {
    if (derived.length === 0) {
      return;
    }
    const found = yield* notes
      .search({ query: request, limit: defaultSearchLimit })
      .pipe(Effect.orDie);
    const numbersOfNotes = numbersInWords(
      found.map(({ text }) => text).join("\n")
    );
    const targets = derived.flatMap(({ expression }) =>
      typedTargetsIn(expression, numbersOfNotes)
    );
    if (targets.length > 0) {
      return yield* refused(typedTargetsMessageOf(name, targets));
    }
  }
);
