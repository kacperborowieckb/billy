import type { JSONValue } from "ai";
import { Effect, Option, Schema } from "effect";

import type { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { TrustLevel } from "../notes/note.ts";
import { codeOfferOf } from "./code-offer.ts";
import type { CodeOfferOf, InputCodeOffer } from "./code-offer.ts";

export interface InputApprovalSummary<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => Effect.Effect<string, ToolFailed>;
}

export type ApprovalSummaryOf = (
  input: unknown
) => Effect.Effect<Option.Option<string>, ToolFailed>;

export const approvalSummaryOf =
  <Input>(
    summary: InputApprovalSummary<Input> | undefined
  ): ApprovalSummaryOf =>
  (input) =>
    summary !== undefined && summary.isInput(input)
      ? summary.of(input).pipe(Effect.map(Option.some))
      : Effect.succeed(Option.none());

export interface OwnerSummaryAccess {
  readonly mayReachDestinations: boolean;
  readonly trustLevel: TrustLevel;
  readonly isFoundUrl: (url: string) => boolean;
}

export interface InputOwnerSummary<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (
    input: Input,
    access: OwnerSummaryAccess
  ) => Effect.Effect<Option.Option<string>>;
}

export type OwnerSummaryOf = (
  input: unknown,
  access: OwnerSummaryAccess
) => Effect.Effect<Option.Option<string>>;

export const ownerSummaryOf =
  <Input>(summary: InputOwnerSummary<Input> | undefined): OwnerSummaryOf =>
  (input, access) =>
    summary !== undefined && summary.isInput(input)
      ? summary.of(input, access)
      : Effect.succeedNone;

export const AnswerLabelsSchema = Schema.Struct({
  approve: Schema.String,
  reject: Schema.String,
});

export type AnswerLabels = typeof AnswerLabelsSchema.Type;

export const encodeAnswerLabels = Schema.encodeSync(
  Schema.fromJsonString(AnswerLabelsSchema)
);

export interface CodeCard {
  readonly line: string;
  readonly details: string;
  readonly answerLabels: AnswerLabels;
  readonly runs?: {
    readonly toolName: string;
    readonly input: JSONValue;
  };
}

export interface InputCodeCard<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (
    input: Input,
    access: OwnerSummaryAccess
  ) => Effect.Effect<Option.Option<CodeCard>, ToolFailed>;
}

export type CodeCardOf = (
  input: unknown,
  access: OwnerSummaryAccess
) => Effect.Effect<Option.Option<CodeCard>, ToolFailed>;

export const codeCardOf =
  <Input>(card: InputCodeCard<Input> | undefined): CodeCardOf =>
  (input, access) =>
    card !== undefined && card.isInput(input)
      ? card.of(input, access)
      : Effect.succeedNone;

export interface InputShortLine<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => Effect.Effect<Option.Option<string>>;
}

export type ShortLineOf = (
  input: unknown
) => Effect.Effect<Option.Option<string>>;

export const shortLineOf =
  <Input>(shortLine: InputShortLine<Input> | undefined): ShortLineOf =>
  (input) =>
    shortLine !== undefined && shortLine.isInput(input)
      ? shortLine.of(input)
      : Effect.succeedNone;

export const shownSummaryOf = ({
  summary,
  shortLine,
  ownerSummary,
}: {
  readonly summary: string;
  readonly shortLine?: string | null | undefined;
  readonly ownerSummary?: string | null | undefined;
}) => {
  const codeSummary = shortLine ?? undefined;
  if (ownerSummary !== undefined && ownerSummary !== null) {
    return { summary: ownerSummary, codeSummary: codeSummary ?? summary };
  }
  return codeSummary === undefined ? { summary } : { summary: codeSummary };
};

export const maxSummaryLength = 3500;

export const quoted = (text: string) => JSON.stringify(text);

const ellipsis = "...";

export const shortenedTo = (maxLength: number, text: string) => {
  if (text.length <= maxLength) {
    return text;
  }
  const cut = text.slice(0, Math.max(0, maxLength - ellipsis.length));
  return `${cut.isWellFormed() ? cut : cut.slice(0, -1)}${ellipsis}`;
};

export const fitsOneApprovalRow = (summary: string) =>
  summary.length <= maxSummaryLength;

export const countOf = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

export interface ShownLines {
  readonly ownerSummaryOf: OwnerSummaryOf;
  readonly shortLineOf: ShortLineOf;
  readonly codeCardOf: CodeCardOf;
  readonly codeOfferOf: CodeOfferOf;
}

export interface ShownLineDefinitions<Input> {
  readonly ownerSummary?: InputOwnerSummary<Input>;
  readonly shortLine?: InputShortLine<Input>;
  readonly codeCard?: InputCodeCard<Input>;
  readonly codeOffer?: InputCodeOffer<Input>;
}

export const shownLinesOf = <Input>(
  definition: ShownLineDefinitions<Input>
): ShownLines => ({
  ownerSummaryOf: ownerSummaryOf(definition.ownerSummary),
  shortLineOf: shortLineOf(definition.shortLine),
  codeCardOf: codeCardOf(definition.codeCard),
  codeOfferOf: codeOfferOf(definition.codeOffer),
});
