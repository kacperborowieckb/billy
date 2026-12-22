import type { BrowserLook } from "../browser/browser-look.ts";

export type PageProblem = "block_page" | "challenge" | "page_error";

const problemPageMaxLength = 1500;
const firstErrorStatus = 400;
const refusalStatuses: ReadonlySet<number> = new Set([
  401, 403, 405, 407, 429, 451,
]);

const challengeSigns =
  /are you (?:a )?(?:human|robot)|just a moment|(?:confirm|prove|verify)(?: that)? you(?:['’]re| are)(?: a| not a)? (?:human|person|robot)|(?:complete|enter|solve) the captcha|unusual traffic|nie jesteś robotem|jesteś człowiekiem/iu;

const refusalSigns =
  /access denied|pardon our interruption|you have been blocked|request was blocked|dostęp (?:został )?zablokowany|odmowa dostępu/iu;

export const pageProblemOf = ({
  status,
  title,
  text,
}: Pick<BrowserLook, "status" | "title" | "text">): PageProblem | undefined => {
  if (text.length >= problemPageMaxLength) {
    return undefined;
  }
  const words = `${title} ${text}`;
  if (challengeSigns.test(words)) {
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
