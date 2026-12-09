import { quoteExcerptMaxLength } from "@repo/contracts/transcript";
import type { QuotedMessage, ShownFile } from "@repo/contracts/transcript";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect } from "effect";

import { files } from "../file/file-schema.ts";
import { isReceivedFileKind } from "../file/file.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  itemOf,
  items,
  quotableKinds,
  quotedOf,
  quoteKeyOf,
} from "./transcript-item-rows.ts";
import type { ItemRow } from "./transcript-item-rows.ts";

type Database = AgentStorage["Service"]["database"];

const distinct = (values: readonly (string | null)[]) => [
  ...new Set(values.flatMap((value) => (value === null ? [] : [value]))),
];

const quotesOf = (database: Database, rows: readonly ItemRow[]) => {
  const repliedToIds = distinct(
    rows.map(({ repliedToChannelMessageId }) => repliedToChannelMessageId)
  );
  return repliedToIds.length === 0
    ? Effect.succeed(new Map<string, QuotedMessage>())
    : database
        .select({
          kind: items.kind,
          channel: items.channel,
          channelMessageId: items.channelMessageId,
          excerpt: sql<string>`substr(coalesce(nullif(${items.text}, ''), ${files.name}, ''), 1, ${quoteExcerptMaxLength})`,
          filename: items.filename,
        })
        .from(items)
        .leftJoin(files, eq(files.fileId, items.fileId))
        .where(
          and(
            inArray(items.channelMessageId, repliedToIds),
            inArray(items.kind, quotableKinds)
          )
        )
        .pipe(
          Effect.map(
            (quoted) =>
              new Map(
                quoted.map((row) => [
                  quoteKeyOf(row.channel, row.channelMessageId),
                  quotedOf(row),
                ])
              )
          )
        );
};

const shownFilesOf = (database: Database, rows: readonly ItemRow[]) => {
  const fileIds = distinct(rows.map(({ fileId }) => fileId));
  return fileIds.length === 0
    ? Effect.succeed(new Map<string, ShownFile>())
    : database
        .select({ fileId: files.fileId, kind: files.kind, name: files.name })
        .from(files)
        .where(inArray(files.fileId, fileIds))
        .pipe(
          Effect.map(
            (found) =>
              new Map(
                found.flatMap(({ kind, ...file }) =>
                  isReceivedFileKind(kind)
                    ? [[file.fileId, { ...file, kind }] as const]
                    : []
                )
              )
          )
        );
};

export const withReferencesIn =
  (database: Database) => (rows: readonly ItemRow[]) =>
    Effect.all([quotesOf(database, rows), shownFilesOf(database, rows)]).pipe(
      Effect.map(([quotes, shownFiles]) =>
        rows.map((row) => itemOf(row, quotes, shownFiles))
      )
    );
