import type { BrowserLook } from "../src/browser/browser-look.ts";
import type { SiteVerdict } from "./trial-contract.ts";

const blockPageSigns =
  /access denied|are you (?:a )?human|captcha|pardon our interruption|unusual traffic|just a moment|verify you are|zablokowan|nie jesteś robotem/iu;

const blockPageMaxLength = 1500;
const pageMinLength = 300;
const firstErrorStatus = 400;

export const verdictOfPage = ({
  status,
  title,
  text,
}: Pick<BrowserLook, "status" | "title" | "text">): SiteVerdict => {
  const sign =
    text.length < blockPageMaxLength
      ? blockPageSigns.exec(`${title} ${text}`)?.[0]
      : undefined;
  if (sign !== undefined) {
    return { result: "blocked", reason: `block page: "${sign}"` };
  }
  if (
    status !== undefined &&
    status >= firstErrorStatus &&
    text.length < blockPageMaxLength
  ) {
    return {
      result: "blocked",
      reason: `status ${status} and only ${text.length} characters of text`,
    };
  }
  return text.length >= pageMinLength
    ? { result: "opened", reason: `${text.length} characters of text` }
    : { result: "failed", reason: `only ${text.length} characters of text` };
};
