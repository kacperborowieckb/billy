import type {
  LastPageValues,
  PageCopyForm,
  SharePageAnswer,
} from "@repo/contracts/billy-page";

import type { PageRequests } from "./page-requests";

export type PageCopy = Extract<SharePageAnswer, { _tag: "Copied" }>;

export type PageShare =
  | { readonly kind: "copied"; readonly copy: PageCopy }
  | { readonly kind: "notCopied"; readonly reason: string };

const notCopied = (reason: string): PageShare => ({
  kind: "notCopied",
  reason,
});

const shownSourcesOf = ({ drawing }: LastPageValues) =>
  Object.fromEntries(
    Object.entries(drawing.sources).map(([name, { readAt, problem }]) => [
      name,
      problem === undefined ? { readAt } : { readAt, problem },
    ])
  );

export const sharePage = async (
  { share }: Pick<PageRequests, "share">,
  page: LastPageValues,
  form: PageCopyForm
): Promise<PageShare> => {
  const answer = await share({
    pageId: page.pageId,
    version: page.version,
    form,
    shown: shownSourcesOf(page),
  });
  switch (answer.kind) {
    case "done": {
      return answer.value._tag === "Copied"
        ? { kind: "copied", copy: answer.value }
        : notCopied(
            answer.value._tag === "NotCopied"
              ? answer.value.reason
              : "The copy is in your Telegram chat."
          );
    }
    case "gone": {
      return notCopied("This page changed or is gone. Refresh it first.");
    }
    case "notAllowed": {
      return notCopied("This page does not open on this iPhone.");
    }
    case "noAnswer": {
      return notCopied(
        "Billy did not answer. Check the network and try again."
      );
    }
    default: {
      return answer satisfies never;
    }
  }
};
