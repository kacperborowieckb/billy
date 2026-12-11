import { Schema } from "effect";

import { McpHub } from "../src/mcp/mcp-hub.ts";
import type { FetchFunction } from "../src/mcp/mcp-outbound-guard.ts";
import { SeedNotionPageSchema } from "./eval-contract.ts";
import type { SeedNotionPage } from "./eval-contract.ts";
import { createEvalNotion, evalNotionOrigin } from "./eval-notion.ts";

const notionPagesKey = "eval-notion-pages";

const decodeNotionPages = Schema.decodeUnknownSync(
  Schema.Array(SeedNotionPageSchema)
);

export class EvalMcpHub extends McpHub {
  private evalNotion: ReturnType<typeof createEvalNotion> | undefined;

  protected override readonly send: FetchFunction = async (input, init) => {
    const request = new Request(input, init);
    return new URL(request.url).origin === evalNotionOrigin
      ? await this.notionServer().fetch(request)
      : new Response(`The Eval Worker has no network: ${request.url}`, {
          status: 503,
        });
  };

  useNotionPages(pages: readonly SeedNotionPage[]) {
    this.ctx.storage.kv.put(notionPagesKey, pages);
    this.evalNotion = createEvalNotion(pages);
  }

  private notionServer() {
    this.evalNotion ??= createEvalNotion(
      decodeNotionPages(this.ctx.storage.kv.get(notionPagesKey) ?? [])
    );
    return this.evalNotion;
  }
}
