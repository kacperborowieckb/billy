import { Effect, Option } from "effect";

import type { ToolFailed } from "../model-gateway/agent-tool.ts";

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

export const shownSummaryOf = ({
  summary,
  ownerSummary,
}: {
  readonly summary: string;
  readonly ownerSummary?: string | null | undefined;
}) =>
  ownerSummary === undefined || ownerSummary === null
    ? { summary }
    : { summary: ownerSummary, codeSummary: summary };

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
