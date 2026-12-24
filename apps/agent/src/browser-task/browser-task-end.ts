import type { BrowserLook } from "../browser/browser-look.ts";
import type {
  BrowserTaskBlockReason,
  BrowserTaskEnd,
  BrowserTaskFailureReason,
  SeenPage,
} from "./browser-task-result.ts";

export const pageOf = ({
  url,
  screenshot,
}: Pick<BrowserLook, "url" | "screenshot">): SeenPage => ({
  url,
  ...(screenshot === undefined ? {} : { screenshot }),
});

export const failedEnd = (
  reason: BrowserTaskFailureReason,
  { address }: { readonly address: string | undefined }
): BrowserTaskEnd => ({
  outcome: "failed",
  reason,
  ...(address === undefined ? {} : { page: { url: address } }),
});

export const blockedEnd = (
  reason: BrowserTaskBlockReason,
  page: SeenPage
): BrowserTaskEnd => ({ outcome: "blocked", reason, page });
