import type { BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";

export type PageProblem = "block_page" | "challenge" | "page_error";

export type SeenText = Pick<BrowserLook, "url" | "status" | "title" | "text">;

const problemPageMaxLength = 1500;
const firstErrorStatus = 400;
const refusalStatuses: ReadonlySet<number> = new Set([
  401, 403, 405, 407, 429, 451,
]);

const challengeSigns =
  /are you (?:a )?(?:human|robot)|just a moment|(?:confirm|prove|verify)(?: that)? you(?:['’]re| are)(?: a| not a)? (?:human|person|robot)|(?:complete|enter|solve) the captcha|unusual traffic|nie jesteś robotem|jesteś człowiekiem/iu;

const refusalSigns =
  /access denied|pardon our interruption|you have been blocked|request was blocked|dostęp (?:został )?zablokowany|odmowa dostępu/iu;

const isChallengeAddress = (url: string) =>
  /\/captcha\b/iu.test(URL.parse(url)?.pathname ?? "");

export const pageProblemOf = ({
  url,
  status,
  title,
  text,
}: SeenText): PageProblem | undefined => {
  if (text.length >= problemPageMaxLength) {
    return undefined;
  }
  const words = `${title} ${text}`;
  if (isChallengeAddress(url) || challengeSigns.test(words)) {
    return "challenge";
  }
  if (
    refusalSigns.test(words) ||
    (status !== undefined && refusalStatuses.has(status))
  ) {
    return "block_page";
  }
  return status !== undefined && status >= firstErrorStatus
    ? "page_error"
    : undefined;
};

const humanProofNames =
  /\bI(?:['’]m| am) (?:a )?(?:human|not a robot)|verify (?:that )?you(?:['’]re| are) (?:a )?human|nie jestem robotem|jestem człowiekiem/iu;

export const asksForHumanProof = (elementName: string) =>
  humanProofNames.test(elementName);

export const clicksHumanProof = (
  step: BrowserStep,
  look: BrowserLook | undefined
) =>
  step._tag === "Click" &&
  look?.elements.some(
    ({ number, name }) => number === step.element && asksForHumanProof(name)
  ) === true;
