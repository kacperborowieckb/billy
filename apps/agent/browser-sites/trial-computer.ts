import { DurableObject } from "cloudflare:workers";
import { Schema } from "effect";

import { browserRunEngine, connectToChrome } from "./engine.ts";
import type { Engine } from "./engine.ts";
import { runSiteList } from "./run-site-list.ts";
import { SiteListRequestSchema } from "./site-report.ts";
import type { EngineName, ReportLine } from "./site-report.ts";

export interface TrialEnv {
  readonly BROWSER: BrowserRun;
  readonly COMPUTER: DurableObjectNamespace<TrialComputer>;
  readonly TRIAL_KEY: string;
}

const chromePort = 8080;
const inactivityTimeoutMillis = 60_000;
const machine = { vcpu: 2, memoryMib: 6144, diskMb: 8000 };

export class TrialComputer extends DurableObject<TrialEnv> {
  get container() {
    const { container } = this.ctx;
    if (container === undefined) {
      throw new Error("The Worker configuration names no container");
    }
    return container;
  }

  async chromePort() {
    const { container } = this;
    if (!container.running) {
      const image = container.images["chrome"];
      if (image === undefined) {
        throw new Error("The Worker configuration names no chrome image");
      }
      container.start({ image, instance: machine, enableInternet: true });
    }
    await container.setInactivityTimeout(inactivityTimeoutMillis);
    return container.getTcpPort(chromePort);
  }

  async stopComputer() {
    if (this.container.running) {
      await this.container.destroy();
    }
  }

  engineOf(name: EngineName): Engine {
    return name === "browser-run"
      ? browserRunEngine(this.env.BROWSER)
      : { connect: async () => connectToChrome(await this.chromePort()) };
  }

  override async fetch(request: Request) {
    const { engine, sites } = Schema.decodeUnknownSync(SiteListRequestSchema)(
      await request.json()
    );
    const { readable, writable } = new TransformStream<
      Uint8Array,
      Uint8Array
    >();
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    const write = (line: ReportLine) =>
      writer.write(encoder.encode(`${JSON.stringify(line)}\n`));
    const run = async () => {
      try {
        await runSiteList(this.engineOf(engine), { sites, write });
        await writer.close();
      } catch (error) {
        await writer.abort(error);
      } finally {
        await this.stopComputer();
      }
    };
    this.ctx.waitUntil(run());
    return new Response(readable, {
      headers: { "content-type": "application/x-ndjson" },
    });
  }
}
