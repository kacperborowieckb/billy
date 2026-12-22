import { BrowserFailed } from "./browser-failed.ts";

export const devtoolsSocketOf = (response: Response) => {
  if (response.webSocket === null) {
    throw new BrowserFailed({
      reason: "engine_unavailable",
      detail: `the browser refused the connection with status ${response.status}`,
    });
  }
  return response.webSocket;
};
