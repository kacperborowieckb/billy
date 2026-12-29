import type { BrowserLook } from "../browser/browser-look.ts";
import type {
  BrowserTaskBlockReason,
  BrowserTaskEnd,
  BrowserTaskFailureReason,
  SeenPage,
} from "./browser-task-result.ts";
import type { TaskState } from "./browser-task-state.ts";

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

export const blockedEnd = (reason: BrowserTaskBlockReason, page: SeenPage) =>
  ({ outcome: "blocked", reason, page }) satisfies BrowserTaskEnd;

export const withoutSiteTextWhenUnread = (
  end: BrowserTaskEnd,
  {
    requestedAddress,
    modelMayKnowSiteText,
  }: Pick<TaskState, "requestedAddress" | "modelMayKnowSiteText">
): BrowserTaskEnd =>
  end.outcome !== "blocked" ||
  modelMayKnowSiteText ||
  requestedAddress === undefined
    ? end
    : {
        ...blockedEnd(
          end.reason,
          pageOf({ ...end.page, url: requestedAddress })
        ),
        holdsNoSiteText: true,
      };
