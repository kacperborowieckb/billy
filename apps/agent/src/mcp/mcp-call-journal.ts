import { Effect } from "effect";

import type { JournalRecord } from "../journal/journal-record.ts";
import type { Journal } from "../journal/journal.ts";

export const journalMcpCall = (
  journal: Journal["Service"],
  call: Extract<JournalRecord, { readonly _tag: "McpToolCalled" }>
) =>
  journal
    .append(call)
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The MCP call was not journaled", cause)
      )
    );
