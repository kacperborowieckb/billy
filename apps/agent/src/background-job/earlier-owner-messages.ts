import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { turnEventOf } from "../personal-agent/burst.ts";
import type { Inbox } from "../personal-agent/inbox.ts";

export const earlierOwnerMessagesOf = (
  inbox: Pick<Inbox["Service"], "ownWordsBefore">,
  behavior: Pick<BehaviorConfig, "jobEarlierOwnerMessages">,
  burst: Burst
) =>
  inbox.ownWordsBefore(
    turnEventOf(burst).eventId,
    behavior.jobEarlierOwnerMessages
  );
