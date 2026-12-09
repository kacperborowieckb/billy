import { DurableObject } from "cloudflare:workers";

import type { ScriptLimits } from "./script-sandbox.ts";
import { runScriptSpike, spikeHostOf } from "./script-spike.ts";

export { TrackerSnapshot } from "./tracker-snapshot.ts";

interface SpikeEnv {
  readonly SCRIPT_LOADER: WorkerLoader;
  readonly SPIKE_AGENT: DurableObjectNamespace<SpikeAgent>;
  readonly SPIKE_TOKEN: string;
}

interface SpikeRequest {
  readonly code: string;
  readonly limits?: Partial<ScriptLimits>;
  readonly seedDays?: number;
}

const trackerEntriesTable = `CREATE TABLE IF NOT EXISTS tracker_entries (
  entry_id TEXT PRIMARY KEY, routine_id TEXT NOT NULL, tracker_id TEXT NOT NULL,
  tracker_version INTEGER NOT NULL, period TEXT NOT NULL, "values" TEXT NOT NULL,
  origin TEXT NOT NULL, record_state TEXT NOT NULL, trust_level TEXT NOT NULL,
  source_event_id TEXT NOT NULL, created_at TEXT NOT NULL)`;

export class SpikeAgent extends DurableObject<SpikeEnv> {
  private seed(days: number) {
    const { sql } = this.ctx.storage;
    sql.exec(trackerEntriesTable);
    sql.exec("DELETE FROM tracker_entries");
    for (let day = 0; day < days; day += 1) {
      const period = new Date(Date.UTC(2026, 0, 1 + day))
        .toISOString()
        .slice(0, 10);
      const coffee = day % 2 === 0;
      const hours = (coffee ? 6 : 7.5) + (day % 3) * 0.25;
      for (const [trackerId, values] of [
        ["sleep", { hours }],
        ["coffee", { done: coffee }],
      ] as const) {
        sql.exec(
          `INSERT INTO tracker_entries VALUES (?, ?, ?, 1, ?, ?, 'check_in', 'confirmed', 'owner', 'seed', ?)`,
          `${trackerId}-${period}`,
          `routine-${trackerId}`,
          trackerId,
          period,
          JSON.stringify(values),
          "2026-12-09T09:00:00.000Z"
        );
      }
    }
  }

  async run({ code, limits = {}, seedDays }: SpikeRequest) {
    this.ctx.storage.sql.exec(trackerEntriesTable);
    if (seedDays !== undefined) {
      this.seed(seedDays);
    }
    return await runScriptSpike(spikeHostOf(this.env, this.ctx), code, limits);
  }
}

export default {
  async fetch(request, env) {
    if (request.headers.get("Authorization") !== `Bearer ${env.SPIKE_TOKEN}`) {
      return new Response(null, { status: 401 });
    }
    const started = Date.now();
    const body = await request.json<SpikeRequest>();
    const report = await env.SPIKE_AGENT.getByName("spike-owner").run(body);
    return Response.json({ ...report, edgeMillis: Date.now() - started });
  },
} satisfies ExportedHandler<SpikeEnv>;
