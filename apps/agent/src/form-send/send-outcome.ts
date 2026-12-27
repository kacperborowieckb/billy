import type {
  FormStopReason,
  PreparedForm,
} from "../prepared-form/prepared-form.ts";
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

export type SendResult =
  | {
      readonly _tag: "Answered";
      readonly answer: "confirmed" | "requested" | "asks_code" | "unconfirmed";
      readonly lines: readonly string[];
    }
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
