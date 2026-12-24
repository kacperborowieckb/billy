import { updateNotStarted } from "@repo/billy-page/app-page";
import type {
  LastPageValues,
  PageUpdateState,
} from "@repo/contracts/billy-page";

import type { PageRequests } from "./page-requests";

export const withoutUpdateState = ({
  update: _update,
  ...page
}: LastPageValues): LastPageValues => page;

export const startPageUpdate = async (
  requests: PageRequests,
  pageId: string
): Promise<PageUpdateState> => {
  const answer = await requests.update(pageId);
  return answer.kind === "done" ? answer.value.update : updateNotStarted;
};
