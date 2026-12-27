import type {
  FormStopReason,
  PreparedForm,
} from "../prepared-form/prepared-form.ts";
import type { CodeStop } from "./code-page.ts";
import type { FormChange } from "./form-check.ts";

export const sendOutcomeNames = [
  "confirmed",
  "requested",
  "asks_code",
  "unconfirmed",
  "failed",
  "changed",
  "expired",
  "withdrawn",
] as const;

export type SendOutcomeName = (typeof sendOutcomeNames)[number];

export interface AnsweredSend {
  readonly _tag: "Answered";
  readonly answer: "confirmed" | "requested" | "unconfirmed";
  readonly lines: readonly string[];
}

export const notConfirmed: AnsweredSend = {
  _tag: "Answered",
  answer: "unconfirmed",
  lines: [],
};

export type SendResult =
  | AnsweredSend
  | { readonly _tag: "AsksCode"; readonly holdMillis: number }
  | { readonly _tag: "CodeNotEntered"; readonly why: CodeStop }
  | { readonly _tag: "NotSent"; readonly why: string }
  | { readonly _tag: "Stopped"; readonly reason: FormStopReason }
  | { readonly _tag: "Gone"; readonly missing?: string }
  | {
      readonly _tag: "AskAgain";
      readonly why: string;
      readonly form: PreparedForm;
    }
  | {
      readonly _tag: "Changed";
      readonly changes: readonly FormChange[];
      readonly form: PreparedForm;
    };
