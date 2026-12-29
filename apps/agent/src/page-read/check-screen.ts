export type CheckScreen = "block_page" | "challenge";

export interface ShownPage {
  readonly url: string;
  readonly title: string;
  readonly text: string;
}

const checkScreenMaxLength = 1500;

const humanProofSigns =
  /are you (?:a )?(?:human|robot)|(?:confirm|prove|verify|verifying)(?: that)? you(?:['’]re| are)(?: a| not a)? (?:human|person|robot)|(?:complete|enter|solve) the captcha|unusual traffic|nie jesteś robotem|jesteś człowiekiem/iu;

const visitCheckSigns =
  /request is being verified|checking your browser before|checking if the site connection is secure/iu;

const waitingOpening =
  /^[^\p{L}\p{N}]*(?:just a moment|one moment,? please)\s*(?:$|\n|\.{2,}|…|\|)/iu;

const refusalSigns = /you have been blocked|request was blocked/iu;

const refusalLine =
  /^[^\p{L}\n]*(?:error[^\p{L}\n]*)?(?:access denied|attention required! \| cloudflare|pardon our interruption|dostęp (?:został )?zablokowany|odmowa dostępu)/imu;

const isChallengeAddress = (url: string) =>
  /\/captcha\b/iu.test(URL.parse(url)?.pathname ?? "");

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
  const words = `${title}\n${text}`;
  if (
    isChallengeAddress(url) ||
    humanProofSigns.test(words) ||
    visitCheckSigns.test(words) ||
    waitingOpening.test(title) ||
    waitingOpening.test(text)
  ) {
    return "challenge";
  }
  return refusalSigns.test(words) || refusalLine.test(words)
    ? "block_page"
    : undefined;
};
