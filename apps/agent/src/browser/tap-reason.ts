import type { ElementKind } from "./browser-look.ts";
import {
  buttonMeaningOf,
  linkHasLastingEffect,
  namesFilter,
} from "./control-words.ts";

export const tapReasons = [
  "sends_form",
  "writes_text",
  "lasting_effect",
  "unknown_effect",
] as const;

export type TapReason = (typeof tapReasons)[number];

export type PersonalFields = "none" | "elsewhere_on_page" | "around";

export interface ControlTraits {
  readonly kind: ElementKind;
  readonly names: readonly string[];
  readonly personalFields: PersonalFields;
  readonly leadsToAddress: boolean;
  readonly addressNamesEffect: boolean;
  readonly submits: "nothing" | "form" | "post_form" | "personal_form";
  readonly opensPart: boolean;
  readonly isOption: boolean;
  readonly answersCookieDialog: boolean;
  readonly isInVote: boolean;
  readonly writes: "nothing" | "search" | "value" | "line" | "text";
}

const buttonIsHarmless = ({
  names,
  personalFields,
  submits,
  opensPart,
  isOption,
  answersCookieDialog,
  isInVote,
}: ControlTraits) => {
  if (submits === "personal_form") {
    return false;
  }
  if (answersCookieDialog && submits !== "post_form") {
    return true;
  }
  const meaning = buttonMeaningOf(names);
  if (meaning === "has_lasting_effect") {
    return false;
  }
  if (meaning === "goes_away" || opensPart) {
    return true;
  }
  if (meaning === "finds") {
    return personalFields !== "around";
  }
  if (submits === "post_form" || isInVote) {
    return false;
  }
  return (
    meaning === "names_value" ||
    isOption ||
    (personalFields === "none" && meaning === "goes_on")
  );
};

const linkIsHarmless = ({
  names,
  personalFields,
  addressNamesEffect,
}: ControlTraits) => {
  if (linkHasLastingEffect(names) || addressNamesEffect) {
    return false;
  }
  if (personalFields === "none") {
    return true;
  }
  const meaning = buttonMeaningOf(names);
  return meaning !== "has_lasting_effect" && meaning !== "goes_on";
};

const hasKnownEffect = ({
  names,
  leadsToAddress,
  addressNamesEffect,
  isInVote,
}: ControlTraits) =>
  leadsToAddress
    ? linkHasLastingEffect(names) || addressNamesEffect
    : isInVote || buttonMeaningOf(names) === "has_lasting_effect";

const typingIsHarmless = ({ names, personalFields, writes }: ControlTraits) =>
  writes === "search" ||
  writes === "value" ||
  (writes === "line" && (personalFields !== "around" || namesFilter(names)));

export const tapReasonOf = (control: ControlTraits): TapReason | undefined => {
  switch (control.kind) {
    case "checkbox":
    case "radio":
    case "select":
    case "file_upload": {
      return undefined;
    }
    case "field": {
      return typingIsHarmless(control) ? undefined : "writes_text";
    }
    case "link":
    case "button": {
      const isHarmless = control.leadsToAddress
        ? linkIsHarmless(control)
        : buttonIsHarmless(control);
      if (isHarmless) {
        return undefined;
      }
      if (
        control.submits === "personal_form" ||
        control.personalFields === "around"
      ) {
        return "sends_form";
      }
      return hasKnownEffect(control) ? "lasting_effect" : "unknown_effect";
    }
    default: {
      return control.kind satisfies never;
    }
  }
};
