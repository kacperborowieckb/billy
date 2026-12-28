import type { JSONValue } from "ai";
import type { DateTime, Option } from "effect";
import { Effect } from "effect";

import type { ToolFailed } from "../model-gateway/tool-failed.ts";
import type { OwnerSummaryAccess } from "./approval-summary.ts";
import type { ChoiceReplies, ProposalChoice } from "./proposal.ts";

export interface OfferedCall {
  readonly input: JSONValue;
  readonly summary: string;
  readonly contentFingerprint?: string;
}

export interface CodeOfferChoice {
  readonly name: string;
  readonly calls: readonly OfferedCall[];
  readonly replies?: ChoiceReplies;
}

export interface CodeOffer {
  readonly cardText: string;
  readonly choices: readonly (CodeOfferChoice | ProposalChoice)[];
  readonly expiresAt?: DateTime.Utc;
}

export interface InputCodeOffer<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (
    input: Input,
    access: OwnerSummaryAccess
  ) => Effect.Effect<Option.Option<CodeOffer>, ToolFailed>;
}

export type CodeOfferOf = (
  input: unknown,
  access: OwnerSummaryAccess
) => Effect.Effect<Option.Option<CodeOffer>, ToolFailed>;

export const codeOfferOf =
  <Input>(offer: InputCodeOffer<Input> | undefined): CodeOfferOf =>
  (input, access) =>
    offer !== undefined && offer.isInput(input)
      ? offer.of(input, access)
      : Effect.succeedNone;
