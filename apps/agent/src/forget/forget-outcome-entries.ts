import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { sameForgetScope } from "./forget-plan.ts";
import type { ForgetScope } from "./forget-plan.ts";

const withoutOutcomeEntries = Effect.fnUntraced(function* withoutOutcomeEntries(
  scope: ForgetScope
) {
  const { database } = yield* AgentStorage;
  const storeRows: ForgetScope["storeRows"][number][] = [];
  for (const { store, rowIds } of scope.storeRows) {
    const outcomeRowIds =
      store === "journal_entries"
        ? new Set(
            (yield* database.all<{ rowId: number }>(
              sql`SELECT rowid AS rowId FROM journal_entries WHERE kind = 'ProactiveMessageOutcome' AND rowid IN (SELECT value FROM json_each(${JSON.stringify(rowIds)}))`
            )).map(({ rowId }) => rowId)
          )
        : new Set<number>();
    const kept = rowIds.filter((rowId) => !outcomeRowIds.has(rowId));
    if (kept.length > 0) {
      storeRows.push({ store, rowIds: kept });
    }
  }
  return { ...scope, storeRows };
});

export const sameForgetScopeExceptOutcomes = Effect.fnUntraced(
  function* sameForgetScopeExceptOutcomes(
    planned: ForgetScope,
    rescanned: ForgetScope
  ) {
    return yield* sameForgetScope(
      yield* withoutOutcomeEntries(planned),
      yield* withoutOutcomeEntries(rescanned)
    );
  }
);
