import { browserFailureReasons } from "../browser/browser-failed.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import { commitReasons } from "./step-class.ts";
import type { CommitReason } from "./step-class.ts";

export const browserTaskOutcomes = [
  "found",
  "not_found",
  "blocked",
  "needs_owner",
  "failed",
] as const;

export type BrowserTaskOutcome = (typeof browserTaskOutcomes)[number];

export const browserStepKinds = [
  "open",
  "click",
  "type",
  "choose",
  "scroll",
  "back",
] as const;

export type BrowserStepKind = (typeof browserStepKinds)[number];

export const browserTaskFailureReasons = [
  ...browserFailureReasons,
  "step_limit",
  "time_limit",
  "model_failed",
] as const;

export type BrowserTaskFailureReason =
  (typeof browserTaskFailureReasons)[number];

export const browserTaskReasons = [
  ...commitReasons,
  ...browserTaskFailureReasons,
] as const;

export interface SeenPage {
  readonly url: string;
  readonly screenshot?: Uint8Array;
}

export type BrowserTaskEnd =
  | {
      readonly outcome: "found";
      readonly page: SeenPage;
      readonly quotes: readonly string[];
    }
  | { readonly outcome: "not_found" | "blocked"; readonly page: SeenPage }
  | {
      readonly outcome: "needs_owner";
      readonly page: SeenPage;
      readonly reason: CommitReason;
    }
  | {
      readonly outcome: "failed";
      readonly page?: SeenPage;
      readonly reason: BrowserTaskFailureReason;
    };

export type BrowserTaskResult = BrowserTaskEnd & {
  readonly steps: readonly BrowserStepKind[];
};

const kindsOfSteps: Readonly<Record<BrowserStep["_tag"], BrowserStepKind>> = {
  Open: "open",
  Click: "click",
  Type: "type",
  Choose: "choose",
  Scroll: "scroll",
  Back: "back",
};

export const kindOfStep = ({ _tag }: BrowserStep) => kindsOfSteps[_tag];

export const commitReasonTexts: Readonly<Record<CommitReason, string>> = {
  asks_password: "The next step needs a password.",
  asks_payment: "The next step needs payment data.",
  asks_name: "The next step needs a name.",
  asks_email: "The next step needs an email address.",
  asks_phone: "The next step needs a phone number.",
  asks_address: "The next step needs an address.",
  sends_form: "The next step sends a form with personal data.",
  sends_contact:
    "The next step gives an email address or a phone number to the site.",
  uploads_file: "The next step sends a file.",
};
