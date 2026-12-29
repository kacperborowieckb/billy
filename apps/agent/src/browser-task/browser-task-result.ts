import { browserFailureReasons } from "../browser/browser-failed.ts";
import type { BrowserFailureReason } from "../browser/browser-failed.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import type { FormFact, PreparedForm } from "../prepared-form/prepared-form.ts";
import { commitReasons } from "./step-class.ts";
import type { CommitReason } from "./step-class.ts";

export const browserTaskOutcomes = [
  "found",
  "not_found",
  "blocked",
  "needs_owner",
  "failed",
  "prepared",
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

export const blockReasons = [
  "block_page",
  "challenge",
  "excluded_site",
] as const;

export type BrowserTaskBlockReason = (typeof blockReasons)[number];

export const isBlockReason = (
  reason: string
): reason is BrowserTaskBlockReason =>
  blockReasons.some((known) => known === reason);

const retiredFailureReasons = ["step_limit"] as const;

const ownFailureReasons = [
  "page_error",
  "no_progress",
  "time_limit",
  "cost_limit",
  "job_cost_limit",
  "stopped",
  "model_failed",
] as const;

export type BrowserTaskFailureReason =
  | Exclude<BrowserFailureReason, "excluded_site">
  | (typeof ownFailureReasons)[number];

export const browserTaskReasons = [
  ...new Set([
    ...commitReasons,
    ...blockReasons,
    ...browserFailureReasons,
    ...ownFailureReasons,
    ...retiredFailureReasons,
  ]),
];

export interface SeenPage {
  readonly url: string;
  readonly screenshot?: Uint8Array;
  readonly comment?: string;
}

export type BrowserTaskEnd =
  | {
      readonly outcome: "found";
      readonly page: SeenPage;
      readonly quotes: readonly string[];
      readonly answer?: string;
    }
  | {
      readonly outcome: "not_found";
      readonly page: SeenPage;
      readonly closest: readonly string[];
      readonly answer?: string;
    }
  | {
      readonly outcome: "blocked";
      readonly page: SeenPage;
      readonly reason: BrowserTaskBlockReason;
      readonly holdsNoSiteText?: true;
      readonly ready?: readonly FormFact[];
    }
  | {
      readonly outcome: "prepared";
      readonly page: SeenPage;
      readonly forms: readonly PreparedForm[];
    }
  | {
      readonly outcome: "needs_owner";
      readonly page: SeenPage;
      readonly reason: CommitReason;
      readonly ready?: readonly FormFact[];
    }
  | {
      readonly outcome: "failed";
      readonly page?: SeenPage;
      readonly reason: BrowserTaskFailureReason;
    };

export type BrowserTaskResult = BrowserTaskEnd & {
  readonly steps: readonly BrowserStepKind[];
};

export const mayHoldSiteText = (result: BrowserTaskResult) =>
  result.outcome !== "blocked" || result.holdsNoSiteText !== true;

const kindsOfSteps: Readonly<Record<BrowserStep["_tag"], BrowserStepKind>> = {
  Open: "open",
  Click: "click",
  Type: "type",
  Choose: "choose",
  Scroll: "scroll",
  Back: "back",
};

export const kindOfStep = ({ _tag }: Pick<BrowserStep, "_tag">) =>
  kindsOfSteps[_tag];

export const commitReasonTexts: Readonly<Record<CommitReason, string>> = {
  asks_password: "The next step needs a password.",
  asks_code: "The next step needs a code that the site sends.",
  asks_payment: "The next step needs payment data.",
  asks_name: "The next step needs a name.",
  asks_email: "The next step needs an email address.",
  asks_phone: "The next step needs a phone number.",
  asks_address: "The next step needs an address.",
  asks_identity:
    "The next step needs a date of birth or the number of an identity document.",
  writes_text: "The next step writes a text for the site.",
  unknown_effect:
    "The next step can send, book, or change something on the site.",
  lasting_effect:
    "The next step sends, books, or changes something on the site.",
  sending_stopped:
    "The site goes on only when it gets data, and code did not let the data out.",
  sends_form: "The next step sends a form with personal data.",
  sends_contact:
    "The next step gives an email address or a phone number to the site.",
  uploads_file: "The next step sends a file.",
};

export const blockReasonTexts: Readonly<
  Record<BrowserTaskBlockReason, string>
> = {
  block_page:
    "The site showed a block page or a check for people in place of its content.",
  challenge:
    "The site checks its visitors before it shows its content, or it asks for proof that a person is there.",
  excluded_site: "The terms of this site do not permit automated visits.",
};

export const failureReasonTexts: Readonly<
  Record<BrowserTaskFailureReason, string>
> = {
  stopped: "The task was stopped.",
  cost_limit: "The cost limit of the Owner is reached.",
  job_cost_limit: "The money for this work is used up.",
  engine_unavailable: "The browser did not start.",
  rate_limited: "The browser service is at its limit now.",
  connection_dropped: "The connection to the browser dropped.",
  timed_out: "The page gave no answer in time.",
  page_unreachable: "The page did not open.",
  element_not_found: "The browser could not use the page.",
  element_not_usable: "The browser could not use the page.",
  no_earlier_page: "The browser could not use the page.",
  command_refused: "The browser could not use the page.",
  page_error: "The site showed an error page.",
  no_progress: "The last steps brought nothing new on the site.",
  time_limit: "The look-up took too long.",
  model_failed: "The next step could not be chosen.",
};
