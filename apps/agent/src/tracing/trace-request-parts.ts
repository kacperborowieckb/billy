import { Effect } from "effect";

import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { withChangedPlainText } from "../schema-text.ts";
import {
  traceRequestParts,
  traceRequestPartUses,
} from "./trace-storage-schema.ts";
import type { RequestPart } from "./traced-request.ts";

type Database = AgentStorage["Service"]["database"];

export const maskedPartOf = (
  part: RequestPart,
  mask: TextMask | undefined
): RequestPart =>
  mask === undefined
    ? part
    : {
        ...part,
        content:
          part.kind === "system"
            ? mask(part.content)
            : JSON.stringify(
                withChangedPlainText(JSON.parse(part.content), mask)
              ),
      };

export const storePartVersion = (
  database: Database,
  { kind, task, hash, content }: RequestPart,
  usedAt: string
) =>
  database
    .insert(traceRequestParts)
    .values({ kind, task, hash, content, lastUsedAt: usedAt })
    .onConflictDoUpdate({
      target: [
        traceRequestParts.kind,
        traceRequestParts.task,
        traceRequestParts.hash,
      ],
      set: { content, lastUsedAt: usedAt, removedByForget: false },
    });

interface PartsOfTrace {
  readonly parts: readonly RequestPart[];
  readonly traceSequence: number;
  readonly usedAt: string;
}

export const storeRequestParts = (
  database: Database,
  { parts, traceSequence, usedAt }: PartsOfTrace
) =>
  Effect.forEach(
    parts,
    (part) =>
      storePartVersion(database, part, usedAt).pipe(
        Effect.andThen(
          database.insert(traceRequestPartUses).values({
            traceSequence,
            kind: part.kind,
            task: part.task,
            hash: part.hash,
          })
        )
      ),
    { discard: true }
  );
