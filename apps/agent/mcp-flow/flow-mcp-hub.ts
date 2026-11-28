import {
  createFakeNotion,
  fakeNotionOrigin,
} from "../control/mcp-flow/fake-notion.ts";
import { McpHub } from "../src/mcp/mcp-hub.ts";
import type { FetchFunction } from "../src/mcp/mcp-outbound-guard.ts";
import {
  createFlowTestServers,
  flowTestServerOrigin,
} from "./flow-test-servers.ts";

const fakeNotion = createFakeNotion();

const testServers = createFlowTestServers();

export class FlowMcpHub extends McpHub {
  private readonly notion = fakeNotion;

  protected override readonly send: FetchFunction = async (input, init) => {
    const request = new Request(input, init);
    const { origin } = new URL(request.url);
    if (origin === flowTestServerOrigin) {
      return await testServers.fetch(request);
    }
    return origin === fakeNotionOrigin
      ? await this.notion.fetch(request)
      : new Response(`The flow has no network: ${request.url}`, {
          status: 503,
        });
  };

  serverCalls() {
    return Promise.resolve(JSON.stringify(this.notion.calls));
  }
}
