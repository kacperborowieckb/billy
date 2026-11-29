import { Option, Schema } from "effect";

import type { McpApprovalRead } from "./mcp-approval-read.ts";
import { quotedServiceText } from "./mcp-line-text.ts";

type TitlesRead = Extract<McpApprovalRead, { readonly _tag: "Titles" }>;

const maxShownTitleCharacters = 60;
const maxShownIdCharacters = 60;

const decodeRecord = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))
);

export const quotedTitleIn = (
  resultText: string,
  titleField: string
): Option.Option<string> =>
  decodeRecord(resultText).pipe(
    Option.flatMap((record) => {
      const title = record[titleField];
      return typeof title === "string"
        ? Option.fromNullishOr(
            quotedServiceText(title, maxShownTitleCharacters)
          )
        : Option.none();
    })
  );

export interface TitledTarget {
  readonly id: string;
  readonly quotedTitle: Option.Option<string>;
}

export interface TitleSummary {
  readonly displayName: string;
  readonly read: TitlesRead;
  readonly targets: readonly TitledTarget[];
  readonly omittedCount: number;
}

const titledGroup = (
  { displayName, read }: TitleSummary,
  titles: readonly string[]
) => {
  if (titles.length === 0) {
    return [];
  }
  const [noun, mark] =
    titles.length === 1 ? [read.one, "title"] : [read.many, "titles"];
  return [`the ${noun} ${titles.join(", ")} (${mark} from ${displayName})`];
};

const untitledGroup = (read: TitlesRead, ids: readonly string[]) => {
  if (ids.length === 0) {
    return [];
  }
  const shownIds = ids
    .map((id) => quotedServiceText(id, maxShownIdCharacters) ?? '"..."')
    .join(", ");
  return [
    ids.length === 1
      ? `the ${read.one} with the id ${shownIds} (code could not read the title)`
      : `the ${read.many} with the ids ${shownIds} (code could not read the titles)`,
  ];
};

export const mcpTitleSummaryOf = (summary: TitleSummary) => {
  const { displayName, read, targets, omittedCount } = summary;
  const titles = targets.flatMap(({ quotedTitle }) =>
    Option.toArray(quotedTitle)
  );
  const untitledIds = targets.flatMap(({ id, quotedTitle }) =>
    Option.isNone(quotedTitle) ? [id] : []
  );
  const groups = [
    ...titledGroup(summary, titles),
    ...untitledGroup(read, untitledIds),
    ...(omittedCount > 0 ? [`${omittedCount} more`] : []),
  ];
  return `${displayName}: ${read.action} ${groups.join(", and ")}`;
};
