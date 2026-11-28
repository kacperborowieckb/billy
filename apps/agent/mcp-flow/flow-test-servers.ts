import { createFakeMcpServer } from "../control/fake-mcp-server.ts";
import {
  flowApiKey,
  flowOperatorClient,
  flowTestServerUrl,
} from "../control/mcp-flow/flow-sign-in-secrets.ts";

export const flowTestServerOrigin = new URL(flowTestServerUrl).origin;

export const createFlowTestServers = () => {
  const clientServer = createFakeMcpServer();
  clientServer.oauth.requireToken(true);
  clientServer.oauth.acceptOnlyClient({
    ...flowOperatorClient,
    method: "client_secret_basic",
  });
  const apiKeyServer = createFakeMcpServer();
  apiKeyServer.requireApiKey(flowApiKey);
  return {
    fetch: (request: Request) =>
      new URL(request.url).pathname.endsWith("/api-key")
        ? apiKeyServer.fetch(request)
        : clientServer.fetch(request),
  };
};
