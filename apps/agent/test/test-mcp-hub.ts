import { McpHub as LiveMcpHub } from "../src/mcp/mcp-hub.ts";
import { fakeMcpServer, fakeOperatorClients, mcpHubWakes } from "./fakes.ts";

const sendToFakeMcpServer = (input: RequestInfo | URL, init?: RequestInit) =>
  fakeMcpServer.fetch(new Request(input, init));

const operatorClientsOfFakes = () => fakeOperatorClients.secret;

export class McpHub extends LiveMcpHub {
  constructor(...args: ConstructorParameters<typeof LiveMcpHub>) {
    super(...args);
    mcpHubWakes.count += 1;
  }

  protected override readonly send = sendToFakeMcpServer;

  protected override readonly operatorClientsSecret = operatorClientsOfFakes;

  completionsWaitingFor(catalogId: string) {
    return this.completer.completionsWaitingFor(catalogId);
  }
}
