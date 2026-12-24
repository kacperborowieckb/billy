import { WorkerEntrypoint } from "cloudflare:workers";

import { localBrowserAt } from "./local-browser-at.ts";

interface LocalBrowserEnv {
  readonly LOCAL_BROWSER_URL: string;
}

export class LocalBrowser extends WorkerEntrypoint<LocalBrowserEnv> {
  quickAction(action: string, options: object) {
    return localBrowserAt(this.env.LOCAL_BROWSER_URL).quickAction(
      action,
      options
    );
  }
}

export default {
  fetch: () => new Response(null, { status: 404 }),
};
