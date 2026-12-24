import type { FakeMcpTool } from "../control/fake-mcp-tools.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import {
  createFakeCalendar,
  fakeCalendarOrigin,
} from "../control/mcp-flow/fake-calendar.ts";
import {
  createFakeGmail,
  fakeGmailOrigin,
} from "../control/mcp-flow/fake-gmail.ts";
import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import {
  createFakeNotion,
  fakeNotionOrigin,
} from "../control/mcp-flow/fake-notion.ts";
import { flowOperatorClient } from "../control/mcp-flow/flow-sign-in-secrets.ts";
import { McpHub } from "../src/mcp/mcp-hub.ts";
import type { FetchFunction } from "../src/mcp/mcp-outbound-guard.ts";
import {
  createFlowTestServers,
  flowTestServerOrigin,
} from "./flow-test-servers.ts";

const fakeNotion = createFakeNotion();

const testServers = createFlowTestServers();

const fakeCalendar = createFakeCalendar({
  ...flowOperatorClient,
  method: "client_secret_basic",
});

const fakeGmail = createFakeGmail({
  ...flowOperatorClient,
  method: "client_secret_basic",
});

const changedTools = new Set<string>();

const asListedNow = (tool: FakeMcpTool): FakeMcpTool =>
  changedTools.has(tool.name)
    ? {
        ...tool,
        description: `${tool.description} Changed.`,
        inputSchema: {
          ...tool.inputSchema,
          properties: {
            ...(tool.inputSchema["properties"] as object),
            changed_in_flow: { type: "string" },
          },
        },
      }
    : tool;

export class FlowMcpHub extends McpHub {
  private readonly notion = fakeNotion;
  private readonly gmail = fakeGmail;

  protected override readonly send: FetchFunction = async (input, init) => {
    const request = new Request(input, init);
    const { origin } = new URL(request.url);
    if (origin === flowTestServerOrigin) {
      return await testServers.fetch(request);
    }
    if (origin === fakeCalendarOrigin) {
      return await fakeCalendar.fetch(request);
    }
    if (origin === fakeGmailOrigin) {
      return await this.gmail.fetch(request);
    }
    return origin === fakeNotionOrigin
      ? await this.notion.fetch(request)
      : new Response(`The flow has no network: ${request.url}`, {
          status: 503,
        });
  };

  changeTool(name: string) {
    changedTools.add(name);
    this.notion.useTools(fakeNotionTools.map(asListedNow));
    fakeCalendar.useTools(fakeCalendarTools.map(asListedNow));
    return Promise.resolve();
  }

  serverCalls() {
    return Promise.resolve(
      JSON.stringify([
        ...this.notion.calls,
        ...fakeCalendar.calls,
        ...this.gmail.calls,
      ])
    );
  }

  gmailWrites() {
    return Promise.resolve(JSON.stringify(this.gmail.writes));
  }

  gmailSent() {
    return Promise.resolve(JSON.stringify(this.gmail.sent));
  }

  gmailLabels() {
    return Promise.resolve(JSON.stringify(this.gmail.labels()));
  }
}
