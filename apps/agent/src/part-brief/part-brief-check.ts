import {
  holdsEmailAddress,
  holdsPhoneNumber,
  withoutContactValues,
} from "./contact-values-in-text.ts";
import { KnownWords } from "./known-words.ts";
import { withoutDiacritics } from "./number-words.ts";
import { holdsOperatorSecret } from "./operator-secrets-in-text.ts";
import { isSmallWord, tokensOf } from "./text-tokens.ts";
import type { TextToken } from "./text-tokens.ts";
import { wordsPlacedBy } from "./words-placed-by.ts";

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
  readonly readPrivateText: boolean;
  readonly profile: string;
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
      readonly foundAt?: string;
    }
  | { readonly _tag: "NeverPermitted"; readonly kind: NeverPermittedKind };

export type PartBriefDecision = "start" | "ask_for_tap" | "refuse";

export interface PartBriefCheck {
  readonly decision: PartBriefDecision;
  readonly details: readonly PartBriefDetail[];
}

interface PlacedToken {
  readonly token: TextToken;
  readonly source: "small_word" | "owner" | "unknown" | PublicResult;
}

const contactUrlPattern = /wa\.me|whatsapp|t\.me|tel:/iu;

const neverPermittedKindsIn = (
  brief: string,
  tokens: readonly PlacedToken[],
  operatorSecrets: readonly string[]
): readonly NeverPermittedKind[] => {
  const knownUrls = tokens.filter(
    ({ token, source }) =>
      token.isUrl && source !== "unknown" && !contactUrlPattern.test(token.text)
  );
  let withoutKnownUrls = brief;
  for (const { token } of knownUrls) {
    withoutKnownUrls = withoutKnownUrls.replace(token.text, () => "|");
  }
  return [
    ...(holdsEmailAddress(brief) ? (["email_address"] as const) : []),
    ...(holdsPhoneNumber(withoutKnownUrls) ? (["phone_number"] as const) : []),
    ...(holdsOperatorSecret(brief, operatorSecrets)
      ? (["operator_secret"] as const)
      : []),
  ];
};

const wordStart = (word: string) => word.slice(0, Math.max(4, word.length - 3));

const comparableWord = (word: string) =>
  withoutDiacritics(word.normalize("NFKC").toLowerCase());

const isInProfile = (profile: string) => {
  const words = tokensOf(profile).map(({ text }) => comparableWord(text));
  return (token: TextToken) => {
    const word = comparableWord(token.text);
    return (
      !isSmallWord(token) &&
      words.some(
        (known) =>
          known === word ||
          (known.length > 3 &&
            word.length > 3 &&
            (known.startsWith(wordStart(word)) ||
              word.startsWith(wordStart(known))))
      )
    );
  };
};

const placedTokensOf = (
  brief: string,
  facts: PartBriefFacts
): readonly PlacedToken[] => {
  const tokens = tokensOf(brief);
  const ownerWords = new KnownWords(
    facts.jobWords
      .filter(({ author }) => author === "owner")
      .map(({ text }) => withoutContactValues(text))
  );
  const placedByOwner = wordsPlacedBy(ownerWords, brief, tokens);
  const pages = facts.publicResults.map((result) => ({
    result,
    placed: wordsPlacedBy(
      new KnownWords([result.text, result.url]),
      brief,
      tokens
    ),
  }));
  const profileHolds = isInProfile(facts.profile);
  return tokens.map((token, index) => {
    if (placedByOwner[index] === true) {
      return { token, source: "owner" };
    }
    const page = profileHolds(token)
      ? undefined
      : pages.find(({ placed }) => placed[index] === true);
    if (page !== undefined) {
      return { token, source: page.result };
    }
    const before = tokens[index - 1];
    const isLoneSmallWord =
      isSmallWord(token) && (before === undefined || !isSmallWord(before));
    return { token, source: isLoneSmallWord ? "small_word" : "unknown" };
  });
};

const detailOf = (
  text: string,
  source: PlacedToken["source"],
  readPrivateText: boolean
): readonly PartBriefDetail[] => {
  if (source === "small_word") {
    return [];
  }
  if (source === "owner") {
    return [{ _tag: "OwnerWords", text }];
  }
  if (source === "unknown") {
    return [{ _tag: "NeedsTap", text }];
  }
  return readPrivateText
    ? [{ _tag: "NeedsTap", text, foundAt: source.url }]
    : [{ _tag: "PublicResult", text, url: source.url }];
};

const detailsOfTokens = (
  brief: string,
  tokens: readonly PlacedToken[],
  readPrivateText: boolean
): readonly PartBriefDetail[] => {
  const groups: {
    source: PlacedToken["source"];
    start: number;
    end: number;
  }[] = [];
  for (const { token, source } of tokens) {
    const last = groups.at(-1);
    if (last?.source === source) {
      last.end = token.end;
    } else {
      groups.push({ source, start: token.start, end: token.end });
    }
  }
  return groups.flatMap(({ source, start, end }) =>
    detailOf(brief.slice(start, end), source, readPrivateText)
  );
};

const plainGapPattern = /^(?: ?[.,;:!?()"'’„”“–—-]? ?|\n)$/u;

const detailsOfGaps = (
  brief: string,
  tokens: readonly TextToken[]
): readonly PartBriefDetail[] => {
  const starts = [0, ...tokens.map(({ end }) => end)];
  const ends = [...tokens.map(({ start }) => start), brief.length];
  return starts
    .map((start, index) => brief.slice(start, ends[index]))
    .filter((gap) => !plainGapPattern.test(gap))
    .map((text) => ({ _tag: "NeedsTap", text }));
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
  const tokens = placedTokensOf(brief, facts);
  const details: readonly PartBriefDetail[] = [
    ...neverPermittedKindsIn(brief, tokens, facts.operatorSecrets).map(
      (kind) => ({ _tag: "NeverPermitted" as const, kind })
    ),
    ...detailsOfTokens(brief, tokens, facts.readPrivateText),
    ...detailsOfGaps(
      brief,
      tokens.map(({ token }) => token)
    ),
  ];
  return { decision: decisionOf(details), details };
};
