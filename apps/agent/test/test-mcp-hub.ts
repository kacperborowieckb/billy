import { McpHub as LiveMcpHub } from "../src/mcp/mcp-hub.ts";
import {
  builtDurableObjectNames,
  recordBuiltObject,
} from "./built-durable-objects.ts";
import {
  fakeCatalogServer,
  fakeMcpServer,
  fakeOperatorClients,
  mcpHubWakes,
} from "./fakes.ts";

const sendToFakeMcpServer = (input: RequestInfo | URL, init?: RequestInit) =>
  fakeMcpServer.fetch(new Request(input, init));

const operatorClientsOfFakes = () => fakeOperatorClients.secret;

export class McpHub extends LiveMcpHub {
  constructor(...[ctx, env]: ConstructorParameters<typeof LiveMcpHub>) {
    super(ctx, {
      ...env,
      MCP_TEST_SERVER_URL: (fakeCatalogServer.url ??
        env.MCP_TEST_SERVER_URL) as Env["MCP_TEST_SERVER_URL"],
    });
    mcpHubWakes.count += 1;
    recordBuiltObject(builtDurableObjectNames.mcpHubs, ctx);
  }

  protected override readonly send = sendToFakeMcpServer;

  protected override readonly operatorClientsSecret = operatorClientsOfFakes;

  completionsWaitingFor(catalogId: string) {
    return this.completer.completionsWaitingFor(catalogId);
  }
}
