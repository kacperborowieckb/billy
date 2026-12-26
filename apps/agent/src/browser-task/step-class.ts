import type { BrowserElement, BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import { tapReasons } from "../browser/tap-reason.ts";
import { holdsContactValue, urlHoldsEmail } from "./contact-values.ts";

export const commitReasons = [
  "asks_password",
  "asks_payment",
  "asks_name",
  "asks_email",
  "asks_phone",
  "asks_address",
  "asks_identity",
  ...tapReasons,
  "sends_contact",
  "uploads_file",
] as const;

export type CommitReason = (typeof commitReasons)[number];

export type StepClass =
  | { readonly _tag: "Look" }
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

export const classOfStep = (
  step: BrowserStep,
  { elements }: Pick<BrowserLook, "elements">,
  modelSaysItSends = false
): StepClass => {
  switch (step._tag) {
    case "Open": {
      return commitOf(urlHoldsEmail(step.url) ? "sends_contact" : undefined);
    }
    case "Click":
    case "Type":
    case "Choose": {
      const element = elements.find(({ number }) => number === step.element);
      const reason =
        element === undefined ? undefined : reasonOfElement(element);
      const reasonOfModel = modelSaysItSends ? "unknown_effect" : undefined;
      const sendsContact = step._tag === "Type" && holdsContactValue(step.text);
      return commitOf(
        reason ?? (sendsContact ? "sends_contact" : reasonOfModel)
      );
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
