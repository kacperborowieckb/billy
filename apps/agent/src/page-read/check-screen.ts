export type CheckScreen = "block_page" | "challenge";

export interface ShownPage {
  readonly url: string;
  readonly title: string;
  readonly text: string;
}

const checkScreenMaxLength = 1500;

const openingLineCount = 2;

const clearCheckSentence =
  /request is being verified|checking your browser before|checking if the site connection is secure|verify(?:ing)? you are human by completing|detected unusual traffic from your|(?:complete|enter|solve) the captcha[^.\n]* to (?:access|continue|proceed|view|visit)/iu;

const humanProofOpening =
  /are you (?:a )?(?:human|robot)|(?:confirm|prove|verify|verifying)(?: that)? you(?:['’]re| are)(?: a| not a)? (?:human|person|robot)|(?:complete|enter|solve) the captcha|detected unusual traffic|nie jesteś robotem|jesteś człowiekiem/iu;

const waitingOpening =
  /^[^\p{L}\p{N}]*(?:just a moment|one moment,? please)\s*(?:$|[.…|])/iu;

const refusalOpening =
  /(?:^|\|)[^\p{L}|]*(?:(?:error|http|sorry)[^\p{L}|]*)?(?:access denied|attention required!|pardon our interruption|you have been blocked|(?:your )?request was blocked|dostęp (?:został )?zablokowany|odmowa dostępu)\s*(?:$|[^\p{L}\s]|(?:by|from|you)\b)/iu;

const isChallengeAddress = (url: string) =>
  /\/captcha\b/iu.test(URL.parse(url)?.pathname ?? "");

const openingOf = (title: string, text: string) => [
  title,
  ...text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .slice(0, openingLineCount),
];

export const isShortAsCheckScreen = (text: string) =>
  text.length < checkScreenMaxLength;

export const checkScreenOf = ({
  url,
  title,
  text,
}: ShownPage): CheckScreen | undefined => {
  if (!isShortAsCheckScreen(text)) {
    return undefined;
  }
  const opening = openingOf(title, text);
  if (
    isChallengeAddress(url) ||
    clearCheckSentence.test(text) ||
    opening.some(
      (line) => humanProofOpening.test(line) || waitingOpening.test(line)
    )
  ) {
    return "challenge";
  }
  return opening.some((line) => refusalOpening.test(line))
    ? "block_page"
    : undefined;
};
