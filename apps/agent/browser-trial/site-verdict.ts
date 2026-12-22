import { pageProblemOf } from "../src/browser-task/page-problem.ts";
import type { BrowserLook } from "../src/browser/browser-look.ts";
import type { SiteVerdict } from "./trial-contract.ts";

const pageMinLength = 300;

export const verdictOfPage = (
  look: Pick<BrowserLook, "status" | "title" | "text">
): SiteVerdict => {
  const { status, text } = look;
  const problem = pageProblemOf(look);
  const reason = `status ${status ?? "none"}, ${text.length} characters of text`;
  if (problem === "block_page" || problem === "challenge") {
    return { result: "blocked", reason: `${problem}: ${reason}` };
  }
  return problem === undefined && text.length >= pageMinLength
    ? { result: "opened", reason }
    : { result: "failed", reason };
};
