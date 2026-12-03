import { WorkerEntrypoint } from "cloudflare:workers";

interface SinkEnv {
  readonly METRICS_SINK_URL: string;
}

export class FakeOperatorMetrics extends WorkerEntrypoint<SinkEnv> {
  async writeDataPoint(point: AnalyticsEngineDataPoint) {
    await fetch(this.env.METRICS_SINK_URL, {
      method: "POST",
      body: JSON.stringify(point),
    });
  }
}

export default {
  fetch: () => new Response(null, { status: 404 }),
};
