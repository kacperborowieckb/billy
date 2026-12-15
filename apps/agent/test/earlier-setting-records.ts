import { env, runInDurableObject } from "cloudflare:test";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import type { SettingOp } from "../src/settings/settings-names.ts";

export interface EarlierRecord {
  readonly table:
    | "pending_approvals"
    | "conversation_messages"
    | "turn_progress";
  readonly column: "proposal" | "frozen_input" | "message";
  readonly op: SettingOp;
  readonly earlierName: string;
}

export const storeAsBeforeOneSettingsTool = async (
  ownerId: string,
  { table, column, op, earlierName }: EarlierRecord
) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => {
      state.storage.sql.exec(
        `UPDATE ${table} SET ${column} = replace(replace(${column}, ?, '{'), ?, ?)`,
        `{"op":"${op}",`,
        `"${settingsToolName}"`,
        `"${earlierName}"`
      );
      return state.storage.sql
        .exec<Record<string, string>>(`SELECT ${column} FROM ${table}`)
        .toArray()
        .map((row) => row[column] ?? "")
        .join("\n");
    }
  );
