import { Option, Predicate, Schema } from "effect";

import { fitsOneApprovalRow } from "../approval/approval-summary.ts";
import { quotedServiceText } from "./mcp-line-text.ts";

const maxShownChanges = 8;
const maxShownTextCharacters = 60;
const maxShownContributorCharacters = 40;
const maxShownContributors = 2;

const keysThatHoldNoText = /^(?:id|type|url)$|_(?:id|ids|url|time|at)$/u;

const contributorsField = {
  contributors: Schema.optionalKey(Schema.Json),
};

const ChangeSchema = Schema.Union([
  Schema.Struct({
    before: Schema.Json,
    after: Schema.optionalKey(Schema.Json),
    ...contributorsField,
  }),
  Schema.Struct({
    before: Schema.optionalKey(Schema.Json),
    after: Schema.Json,
    ...contributorsField,
  }),
]);

const decodeReply = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Json)
);

const decodeChange = Schema.decodeUnknownOption(ChangeSchema);

const decodeContributors = Schema.decodeUnknownOption(
  Schema.Array(Schema.Json)
);

const isChange = Schema.is(ChangeSchema);

const isJsonObject = (value: Schema.Json): value is Schema.JsonObject =>
  Predicate.isObject(value);

const changeListsIn = (value: Schema.Json): readonly Schema.Json[] => {
  if (Array.isArray(value)) {
    return value.some(isChange) ? value : value.flatMap(changeListsIn);
  }
  return isJsonObject(value) ? Object.values(value).flatMap(changeListsIn) : [];
};

const textsIn = (value: Schema.Json): readonly string[] => {
  if (Predicate.isString(value)) {
    return [value];
  }
  if (Predicate.isNumber(value) || Predicate.isBoolean(value)) {
    return [String(value)];
  }
  if (Array.isArray(value)) {
    return value.flatMap(textsIn);
  }
  return isJsonObject(value)
    ? Object.entries(value).flatMap(([key, member]) =>
        keysThatHoldNoText.test(key) ? [] : textsIn(member)
      )
    : [];
};

const quotedTextOf = (value: Schema.Json | undefined, maxCharacters: number) =>
  quotedServiceText(textsIn(value ?? null).join(" "), maxCharacters);

const contributorsText = (contributors: Schema.Json | undefined) => {
  const names = Option.getOrElse(
    decodeContributors(contributors),
    () => []
  ).flatMap(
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

const shownChangeOf = (entry: Schema.Json) =>
  decodeChange(entry).pipe(
    Option.flatMap(({ before, after, contributors }) =>
      Option.fromNullishOr(
        effectText(
          quotedTextOf(before, maxShownTextCharacters),
          quotedTextOf(after, maxShownTextCharacters)
        )
      ).pipe(Option.map((text) => `${text}${contributorsText(contributors)}`))
    )
  );

export const shownMcpChangesIn = (
  resultText: string
): Option.Option<readonly string[]> => {
  const changes = Option.match(decodeReply(resultText), {
    onNone: () => [],
    onSome: changeListsIn,
  }).map(shownChangeOf);
  return changes.some(Option.isSome)
    ? Option.some(changes.map(Option.getOrElse(() => unshownChange)))
    : Option.none();
};

export interface ChangeSummary {
  readonly summary: string;
  readonly displayName: string;
  readonly note: string;
  readonly shownChanges: Option.Option<readonly string[]>;
}

const listedChangesOf = (changes: readonly string[], listedCount: number) => {
  const more = changes.length - listedCount;
  return [
    ...changes.slice(0, listedCount),
    ...(more > 0 ? [`and ${more} more`] : []),
  ].join("; ");
};

const fittingChangeLineOf = (
  changes: readonly string[],
  lineOf: (listedChanges: string) => string
) => {
  let listedCount = Math.min(changes.length, maxShownChanges);
  let line = lineOf(listedChangesOf(changes, listedCount));
  while (listedCount > 0 && !fitsOneApprovalRow(line)) {
    listedCount -= 1;
    line = lineOf(listedChangesOf(changes, listedCount));
  }
  return line;
};

export const mcpChangeSummaryOf = ({
  summary,
  displayName,
  note,
  shownChanges,
}: ChangeSummary) =>
  Option.match(shownChanges, {
    onNone: () => `${summary} (code could not read the changes). ${note}`,
    onSome: (changes) =>
      fittingChangeLineOf(
        changes,
        (listed) =>
          `${summary}. It undoes (changes from ${displayName}): ${listed}. ${note}`
      ),
  });
