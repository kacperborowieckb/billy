import type { BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import {
  checkScreenOf,
  isShortAsCheckScreen,
} from "../page-read/check-screen.ts";
import type { CheckScreen } from "../page-read/check-screen.ts";

export type PageProblem = CheckScreen | "page_error";

export type SeenText = Pick<BrowserLook, "url" | "status" | "title" | "text">;

const firstErrorStatus = 400;
const refusalStatuses: ReadonlySet<number> = new Set([
  401, 403, 405, 407, 429, 451,
]);

const problemOfStatus = (status: number): PageProblem | undefined => {
  if (refusalStatuses.has(status)) {
    return "block_page";
  }
  return status >= firstErrorStatus ? "page_error" : undefined;
};

export const pageProblemOf = ({
  status,
  ...page
}: SeenText): PageProblem | undefined => {
  if (!isShortAsCheckScreen(page.text)) {
    return undefined;
  }
  return (
    checkScreenOf(page) ??
    (status === undefined ? undefined : problemOfStatus(status))
  );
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
