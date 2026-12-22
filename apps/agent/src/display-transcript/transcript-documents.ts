import { and, eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { items } from "./transcript-item-rows.ts";

type Database = AgentStorage["Service"]["database"];

export interface StoredDocument {
  readonly itemId: string;
  readonly filename: string;
  readonly text: string;
  readonly fileId: string | null;
}

export const documentIn = (database: Database) => (itemId: string) =>
  database
    .select({
      itemId: items.itemId,
      filename: items.filename,
      text: items.text,
      fileId: items.fileId,
    })
    .from(items)
    .where(and(eq(items.itemId, itemId), eq(items.kind, "BillyDocument")))
    .limit(1)
    .pipe(
      Effect.map((rows) =>
        Option.flatMap(
          Option.fromUndefinedOr(rows.at(0)),
          ({ filename, text, fileId }): Option.Option<StoredDocument> =>
            filename === null
              ? Option.none()
              : Option.some({ itemId, filename, text, fileId })
        )
      )
    );
