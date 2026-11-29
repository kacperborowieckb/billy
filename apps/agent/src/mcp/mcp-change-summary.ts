import { Option, Predicate, Schema } from "effect";

import { quotedServiceText } from "./mcp-line-text.ts";

const maxShownChanges = 8;
const maxShownTextCharacters = 60;
const maxShownContributorCharacters = 40;
const maxShownContributors = 2;

const keysThatHoldNoText = /^(?:id|type|url)$|_(?:id|ids|url|time|at)$/u;

const decodeJson = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Unknown)
);

type JsonObject = Readonly<Record<string, unknown>>;

const isChangeRecord = (value: unknown): value is JsonObject =>
  Predicate.isObject(value) &&
  (Object.hasOwn(value, "before") || Object.hasOwn(value, "after"));

const changeListsIn = (value: unknown): readonly unknown[] => {
  if (Array.isArray(value)) {
    return value.some(isChangeRecord) ? value : value.flatMap(changeListsIn);
  }
  return Predicate.isObject(value)
    ? Object.values(value).flatMap(changeListsIn)
    : [];
};

const textsIn = (value: unknown): readonly string[] => {
  if (Predicate.isString(value)) {
    return [value];
  }
  if (Predicate.isNumber(value) || Predicate.isBoolean(value)) {
    return [String(value)];
  }
  if (Array.isArray(value)) {
    return value.flatMap(textsIn);
  }
  return Predicate.isObject(value)
    ? Object.entries(value).flatMap(([key, member]) =>
        keysThatHoldNoText.test(key) ? [] : textsIn(member)
      )
    : [];
};

const quotedTextOf = (value: unknown, maxCharacters: number) =>
  quotedServiceText(textsIn(value).join(" "), maxCharacters);

const contributorsText = (contributors: unknown) => {
  const names = (Array.isArray(contributors) ? contributors : []).flatMap(
    (contributor) =>
      quotedTextOf(contributor, maxShownContributorCharacters) ?? []
  );
  if (names.length === 0) {
    return "";
  }
  const more = names.length - maxShownContributors;
  const shown = names.slice(0, maxShownContributors).join(", ");
  return more > 0 ? ` by ${shown} and ${more} more` : ` by ${shown}`;
};

const effectText = (before: string | undefined, after: string | undefined) => {
  if (before === undefined) {
    return after === undefined ? undefined : `added ${after}`;
  }
  return after === undefined
    ? `removed ${before}`
    : `changed ${before} to ${after}`;
};

const unshownChange = "a change that code cannot show";

const shownChangeOf = (change: unknown) => {
  if (!isChangeRecord(change)) {
    return Option.none<string>();
  }
  const effect = effectText(
    quotedTextOf(change["before"], maxShownTextCharacters),
    quotedTextOf(change["after"], maxShownTextCharacters)
  );
  return Option.fromNullishOr(effect).pipe(
    Option.map((text) => `${text}${contributorsText(change["contributors"])}`)
  );
};

export const shownMcpChangesIn = (
  resultText: string
): Option.Option<string> => {
  const changes = Option.match(decodeJson(resultText), {
    onNone: () => [],
    onSome: changeListsIn,
  }).map(shownChangeOf);
  if (!changes.some(Option.isSome)) {
    return Option.none();
  }
  const more = changes.length - maxShownChanges;
  return Option.some(
    [
      ...changes
        .slice(0, maxShownChanges)
        .map(Option.getOrElse(() => unshownChange)),
      ...(more > 0 ? [`and ${more} more`] : []),
    ].join("; ")
  );
};

export interface ChangeSummary {
  readonly summary: string;
  readonly displayName: string;
  readonly note: string;
  readonly shownChanges: Option.Option<string>;
}

export const mcpChangeSummaryOf = ({
  summary,
  displayName,
  note,
  shownChanges,
}: ChangeSummary) =>
  Option.match(shownChanges, {
    onNone: () => `${summary} (code could not read the changes). ${note}`,
    onSome: (changes) =>
      `${summary}. It undoes (changes from ${displayName}): ${changes}. ${note}`,
  });
