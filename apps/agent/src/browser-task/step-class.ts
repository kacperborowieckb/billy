import type { BrowserElement, BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import { tapReasons } from "../browser/tap-reason.ts";
import { holdsContactValue, urlHoldsEmail } from "./contact-values.ts";

export const commitReasons = [
  "asks_password",
  "asks_code",
  "asks_payment",
  "asks_name",
  "asks_email",
  "asks_phone",
  "asks_address",
  "asks_identity",
  ...tapReasons,
  "sends_contact",
  "uploads_file",
  "sending_stopped",
] as const;

export type CommitReason = (typeof commitReasons)[number];

export type StepClass =
  | { readonly _tag: "Look" }
  | { readonly _tag: "LookWithSendingStopped" }
  | { readonly _tag: "Commit"; readonly reason: CommitReason };

const commitOf = (reason: CommitReason | undefined): StepClass =>
  reason === undefined ? { _tag: "Look" } : { _tag: "Commit", reason };

const reasonOfElement = ({
  kind,
  asksFor,
  tapReason,
}: BrowserElement): CommitReason | undefined => {
  if (kind === "file_upload") {
    return "uploads_file";
  }
  if (asksFor !== undefined) {
    return `asks_${asksFor}`;
  }
  return tapReason;
};

const holdsOwnerValue = ({ asksFor, value = "" }: BrowserElement) =>
  asksFor !== undefined && value.trim() !== "";

export const isClickedWithSendingStopped = (
  { kind, asksFor, tapReason }: BrowserElement,
  elements: readonly BrowserElement[]
) =>
  (kind === "button" || kind === "link") &&
  asksFor === undefined &&
  tapReason === "unknown_effect" &&
  !elements.some(holdsOwnerValue);

export interface StepRules {
  readonly modelSaysItSends?: boolean;
  readonly canStopSending?: boolean;
}

type StepOnElement = Extract<BrowserStep, { readonly element: number }>;

const classOfStepOn = (
  step: StepOnElement,
  elements: readonly BrowserElement[],
  { modelSaysItSends = false, canStopSending = false }: StepRules
): StepClass => {
  const element = elements.find(({ number }) => number === step.element);
  if (
    step._tag === "Click" &&
    element !== undefined &&
    canStopSending &&
    !modelSaysItSends &&
    isClickedWithSendingStopped(element, elements)
  ) {
    return { _tag: "LookWithSendingStopped" };
  }
  const reason = element === undefined ? undefined : reasonOfElement(element);
  const reasonOfModel = modelSaysItSends ? "unknown_effect" : undefined;
  const sendsContact = step._tag === "Type" && holdsContactValue(step.text);
  return commitOf(reason ?? (sendsContact ? "sends_contact" : reasonOfModel));
};

export const classOfStep = (
  step: BrowserStep,
  { elements }: Pick<BrowserLook, "elements">,
  rules: StepRules = {}
): StepClass => {
  switch (step._tag) {
    case "Open": {
      return commitOf(urlHoldsEmail(step.url) ? "sends_contact" : undefined);
    }
    case "Click":
    case "Type":
    case "Choose": {
      return classOfStepOn(step, elements, rules);
    }
    case "Scroll":
    case "Back": {
      return { _tag: "Look" };
    }
    default: {
      return step satisfies never;
    }
  }
};
