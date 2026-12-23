import {
  holdsEmailAddress,
  holdsPhoneNumber,
  textsBetweenContactValues,
} from "./contact-values-in-text.ts";
import { holdsOperatorSecret } from "./operator-secrets-in-text.ts";
import { isQuoteOf, partsBySource, withPlainSpaces } from "./quotes-of-text.ts";

export interface JobWordsText {
  readonly text: string;
  readonly author: "owner" | "model";
}

export interface PublicResult {
  readonly url: string;
  readonly text: string;
}

export interface PartBriefFacts {
  readonly jobWords: readonly JobWordsText[];
  readonly publicResults: readonly PublicResult[];
  readonly knowsPrivateText: boolean;
  readonly operatorSecrets: readonly string[];
}

export type NeverPermittedKind =
  | "email_address"
  | "phone_number"
  | "operator_secret";

export type PartBriefDetail =
  | { readonly _tag: "OwnerWords"; readonly text: string }
  | {
      readonly _tag: "PublicResult";
      readonly text: string;
      readonly url: string;
    }
  | {
      readonly _tag: "NeedsTap";
      readonly text: string;
      readonly reason: "unknown_text" | "new_combination";
    }
  | {
      readonly _tag: "NeedsTap";
      readonly text: string;
      readonly reason: "chosen_from_a_page";
      readonly url: string;
    }
  | { readonly _tag: "NeverPermitted"; readonly kind: NeverPermittedKind };

export type PartBriefDecision = "start" | "ask_for_tap" | "refuse";

export interface PartBriefCheck {
  readonly decision: PartBriefDecision;
  readonly details: readonly PartBriefDetail[];
}

type KnownSource =
  | { readonly _tag: "OwnerWords" }
  | { readonly _tag: "PublicResult"; readonly url: string };

const ownerSource: KnownSource = { _tag: "OwnerWords" };

const knownSourcesOf = ({
  jobWords,
  publicResults,
  operatorSecrets,
}: PartBriefFacts) => {
  const ownerTexts = jobWords
    .filter(({ author }) => author === "owner")
    .flatMap(({ text }) => textsBetweenContactValues(text))
    .filter(
      (text) =>
        !(
          holdsEmailAddress(text) ||
          holdsPhoneNumber(text) ||
          holdsOperatorSecret(text, operatorSecrets)
        )
    )
    .map(withPlainSpaces);
  const pages = publicResults.map(({ url, text }) => ({
    source: { _tag: "PublicResult", url } satisfies KnownSource,
    url,
    text: withPlainSpaces(text),
  }));
  return (words: string): KnownSource | undefined =>
    ownerTexts.some((text) => isQuoteOf(words, text))
      ? ownerSource
      : pages.find(({ url, text }) => words === url || isQuoteOf(words, text))
          ?.source;
};

const urlPattern = /https?:\/\/\S+/giu;

const contactSitePattern =
  /^https?:\/\/(?:[^/]*\.)?(?:wa\.me|whatsapp\.com|signal\.me|t\.me|viber\.com)\//iu;

const withoutPageUrls = (
  brief: string,
  publicResults: readonly PublicResult[]
) =>
  brief.replaceAll(urlPattern, (url) =>
    !contactSitePattern.test(url) &&
    publicResults.some((page) => page.url === url || isQuoteOf(url, page.text))
      ? "|"
      : url
  );

const neverPermittedIn = (
  brief: string,
  { operatorSecrets, publicResults }: PartBriefFacts
): readonly PartBriefDetail[] => {
  const kinds: readonly (readonly [NeverPermittedKind, boolean])[] = [
    ["email_address", holdsEmailAddress(brief)],
    ["phone_number", holdsPhoneNumber(withoutPageUrls(brief, publicResults))],
    ["operator_secret", holdsOperatorSecret(brief, operatorSecrets)],
  ];
  return kinds
    .filter(([, isHeld]) => isHeld)
    .map(([kind]) => ({ _tag: "NeverPermitted", kind }));
};

const detailOf = (
  text: string,
  source: KnownSource | undefined,
  knowsPrivateText: boolean
): PartBriefDetail => {
  if (source === undefined) {
    return { _tag: "NeedsTap", text, reason: "unknown_text" };
  }
  return source._tag === "PublicResult" && knowsPrivateText
    ? {
        _tag: "NeedsTap",
        text,
        reason: "chosen_from_a_page",
        url: source.url,
      }
    : { ...source, text };
};

const detailsOf = (
  brief: string,
  facts: PartBriefFacts
): readonly PartBriefDetail[] => {
  const sourceOf = knownSourcesOf(facts);
  const wholeSource = sourceOf(brief);
  if (wholeSource !== undefined) {
    return [detailOf(brief, wholeSource, facts.knowsPrivateText)];
  }
  return [
    ...partsBySource(brief, sourceOf).map(({ text, source }) =>
      detailOf(text, source, facts.knowsPrivateText)
    ),
    { _tag: "NeedsTap", text: brief, reason: "new_combination" },
  ];
};

const decisionOf = (details: readonly PartBriefDetail[]): PartBriefDecision => {
  if (details.some(({ _tag }) => _tag === "NeverPermitted")) {
    return "refuse";
  }
  return details.some(({ _tag }) => _tag === "NeedsTap")
    ? "ask_for_tap"
    : "start";
};

export const checkPartBrief = (
  brief: string,
  facts: PartBriefFacts
): PartBriefCheck => {
  const details = [
    ...neverPermittedIn(brief, facts),
    ...detailsOf(brief, facts),
  ];
  return { decision: decisionOf(details), details };
};
