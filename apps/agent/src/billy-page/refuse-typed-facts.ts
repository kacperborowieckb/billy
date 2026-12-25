import { Effect } from "effect";

import { routineTodayOf } from "../routine/routine-today.ts";
import type { DeclaredPage, MakePageServices } from "./make-page.ts";
import { refuseTypedDays, refuseUnusableAlso } from "./page-query.ts";
import { refused } from "./page-refused.ts";
import type { PageRefused } from "./page-refused.ts";
import type { DeclaredSource } from "./page-source.ts";
import type { PageValue } from "./page-value.ts";
import { refuseTypedArgumentDays } from "./typed-argument-days.ts";
import { typedNumbersOf } from "./typed-numbers.ts";
import {
  futureDaysTypedIn,
  typedValuesOfScript,
} from "./typed-script-values.ts";
import { refuseTypedTargets } from "./typed-targets.ts";

type SourceOfVersion = DeclaredPage["sources"][number];

const quoted = (texts: readonly string[]) =>
  texts.map((text) => JSON.stringify(text)).join(", ");

export const typedNumbersMessageOf = (numbers: readonly string[]) =>
  `The layout or a label holds ${numbers.length === 1 ? "a number" : "numbers"} that no source gave: ${quoted(numbers)}. A page shows only numbers from its sources. Put each number in a source and refer to it by name, such as {{garden.plantedOn | date}}, or write the text with no digit.`;

const refuseTypedNumbers = Effect.fnUntraced(function* refuseTypedNumbers({
  layout,
  sources,
}: Pick<DeclaredPage, "layout" | "sources">) {
  const numbers = yield* typedNumbersOf(layout, sources);
  if (numbers.length > 0) {
    return yield* refused(typedNumbersMessageOf(numbers));
  }
});

export const typedValuesMessageOf = (name: string, values: readonly string[]) =>
  `The Script of the source ${name} holds facts that you typed into it: ${quoted(values)}. A typed fact stays old when the record changes. Read it from its record with the api, such as from the words of a Note from api.notes. When only the Owner's message holds it, save it in a Note first, and read it from there. Write a label with no digit.`;

const refuseTypedFactsIn = (
  sources: readonly SourceOfVersion[],
  typedFactsOf: (script: string, name: string) => readonly string[]
) =>
  Effect.forEach(
    sources,
    (source) => {
      const typed =
        source.kind !== "kept" && "script" in source
          ? typedFactsOf(source.script, source.name)
          : [];
      return typed.length > 0
        ? Effect.fail(refused(typedValuesMessageOf(source.name, typed)))
        : Effect.void;
    },
    { discard: true }
  );

const refuseFutureDays = Effect.fnUntraced(function* refuseFutureDays(
  { sources: { ownerTimeZone } }: Pick<MakePageServices, "sources">,
  { sources }: Pick<DeclaredPage, "sources">
) {
  const today = yield* routineTodayOf(ownerTimeZone);
  yield* refuseTypedFactsIn(sources, (script) =>
    futureDaysTypedIn(script, today)
  );
});

export const refuseReturnedConstants = (
  { sources }: Pick<DeclaredPage, "sources">,
  values: readonly PageValue[]
) =>
  refuseTypedFactsIn(sources, (script, name) =>
    typedValuesOfScript(
      script,
      values.find(({ source }) => source === name)?.data
    )
  );

const declaredSourcesOf = ({ sources }: Pick<DeclaredPage, "sources">) =>
  sources.filter((source): source is DeclaredSource => source.kind !== "kept");

const staleFactChecksOf = (
  { sources: { stores } }: Pick<MakePageServices, "sources">,
  source: DeclaredSource,
  request: string
): readonly Effect.Effect<void, PageRefused>[] => {
  switch (source.kind) {
    case "query": {
      return [
        refuseUnusableAlso(source),
        refuseTypedDays(source),
        refuseTypedTargets(stores.notes, source, request),
      ];
    }
    case "service": {
      return [refuseTypedArgumentDays(source)];
    }
    case "script":
    case "research": {
      return [];
    }
    default: {
      return source satisfies never;
    }
  }
};

export const typedFactChecksOf = (
  services: Pick<MakePageServices, "sources">,
  page: Pick<DeclaredPage, "layout" | "request" | "sources">
): readonly Effect.Effect<void, PageRefused>[] => [
  ...declaredSourcesOf(page).flatMap((source) =>
    staleFactChecksOf(services, source, page.request)
  ),
  refuseTypedNumbers(page),
  refuseFutureDays(services, page),
];
