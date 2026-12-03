import { WorkerEntrypoint } from "cloudflare:workers";

interface SinkEnv {
  readonly METRICS_SINK_URL: string;
}

export class FakeOperatorMetrics extends WorkerEntrypoint<SinkEnv> {
  async writeDataPoint(point: AnalyticsEngineDataPoint) {
    const accepted = fetch(this.env.METRICS_SINK_URL, {
      method: "POST",
      body: JSON.stringify(point),
    });
    this.ctx.waitUntil(accepted);
    await accepted;
  }
}

export default {
  fetch: () => new Response(null, { status: 404 }),
};
