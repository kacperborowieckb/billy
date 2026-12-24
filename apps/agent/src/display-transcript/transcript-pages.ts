import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { Effect, Option } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { items } from "./transcript-item-rows.ts";
import type { ItemRow } from "./transcript-item-rows.ts";

type Database = AgentStorage["Service"]["database"];

const billyMessageKinds: readonly ItemRow["kind"][] = [
  "BillyApprovals",
  "BillyDocument",
  "BillyOwnerProofLink",
  "BillyText",
];

export const transcriptPagesIn = (database: Database) => {
  const pagesOfMessages = (
    channel: ChannelName,
    channelMessageIds: readonly string[]
  ) =>
    channelMessageIds.length === 0
      ? Effect.succeed([])
      : database
          .selectDistinct({ pageId: items.pageId })
          .from(items)
          .where(
            and(
              eq(items.channel, channel),
              inArray(items.channelMessageId, channelMessageIds),
              isNotNull(items.pageId)
            )
          )
          .pipe(
            Effect.map((rows) =>
              rows.flatMap(({ pageId }) => (pageId === null ? [] : [pageId]))
            )
          );

  const pageOfLastBillyMessage = (channel: ChannelName) =>
    database
      .select({ pageId: items.pageId })
      .from(items)
      .where(
        and(eq(items.channel, channel), inArray(items.kind, billyMessageKinds))
      )
      .orderBy(desc(items.cursor))
      .limit(1)
      .pipe(Effect.map(([last]) => Option.fromNullishOr(last?.pageId)));

  return { pagesOfMessages, pageOfLastBillyMessage };
};
