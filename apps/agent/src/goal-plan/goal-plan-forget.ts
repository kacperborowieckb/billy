import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";

const idList = (ids: readonly string[]) => JSON.stringify(ids);

export const goalPlanIdsOfProfileEntries = Effect.fnUntraced(
  function* goalPlanIdsOfProfileEntries(profileEntryIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const rows = yield* database.all<{ id: string }>(
      sql`SELECT goal_plan_id AS id FROM goal_plans WHERE EXISTS (SELECT 1 FROM json_each(goal_plans.profile_entry_ids) AS linked WHERE linked.value IN (SELECT value FROM json_each(${idList(profileEntryIds)})))`
    );
    return rows.map(({ id }) => id);
  }
);

export const turnEventIdsOfGoalPlans = Effect.fnUntraced(
  function* turnEventIdsOfGoalPlans(goalPlanIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const picked = sql`goal_plan_id IN (SELECT value FROM json_each(${idList(goalPlanIds)}))`;
    const rows = yield* database.all<{ id: string }>(
      sql`SELECT source_event_id AS id FROM goal_plans WHERE ${picked}
        UNION SELECT brief_event_id FROM goal_plans WHERE shown_at IS NOT NULL AND ${picked}`
    );
    return rows.map(({ id }) => id);
  }
);

export const unlinkRoutinesFromGoalPlans = Effect.fnUntraced(
  function* unlinkRoutinesFromGoalPlans(routineIds: readonly string[]) {
    if (routineIds.length === 0) {
      return;
    }
    const { database } = yield* AgentStorage;
    const forgotten = sql`(SELECT value FROM json_each(${idList(routineIds)}))`;
    yield* database.run(
      sql`UPDATE goal_plans SET routine_ids = (SELECT json_group_array(value) FROM json_each(goal_plans.routine_ids) WHERE value NOT IN ${forgotten}) WHERE EXISTS (SELECT 1 FROM json_each(goal_plans.routine_ids) WHERE value IN ${forgotten})`
    );
  }
);
