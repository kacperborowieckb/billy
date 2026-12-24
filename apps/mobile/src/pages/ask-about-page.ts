import { pageReplyTargetOf } from "@repo/contracts/billy-page";
import type { LastPageValues } from "@repo/contracts/billy-page";

import type { ReplyTarget } from "../chat/messages";

export const replyTargetOfPage = ({
  pageId,
  drawing,
}: LastPageValues): ReplyTarget => ({
  channelMessageId: pageReplyTargetOf(pageId),
  quote: { sender: "billy", text: drawing.name },
});
