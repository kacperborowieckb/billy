import { Schema } from "effect";

import { textResult } from "../control/fake-mcp-options.ts";
import { createFakeMcpServer } from "../control/fake-mcp-server.ts";
import type { FakeMcpTool } from "../control/fake-mcp-tools.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import { fakeCalendarOrigin } from "../control/mcp-flow/fake-calendar.ts";
import { fakeGmailThreadNames } from "../control/mcp-flow/fake-gmail-inbox.ts";
import {
  fakeGmailOrigin,
  fakeGmailTools,
} from "../control/mcp-flow/fake-gmail.ts";
import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { mcpEntryOf } from "../src/mcp/mcp-catalog.ts";
import { McpHub } from "../src/mcp/mcp-hub.ts";
import type { FetchFunction } from "../src/mcp/mcp-outbound-guard.ts";
import { createEvalCalendar } from "./eval-calendar.ts";
import type { EvalCalendarEvent } from "./eval-calendar.ts";
import { SeedNotionPageSchema } from "./eval-contract.ts";
import type { SeedGmailThreads, SeedNotionPage } from "./eval-contract.ts";
import { createEvalGmail, recentGmailInbox } from "./eval-gmail.ts";
import { createEvalNotion, evalNotionOrigin } from "./eval-notion.ts";

const notionPagesKey = "eval-notion-pages";

const gmailSeedKey = "eval-gmail";

const calendarEventsKey = "eval-calendar-events";

const failingOriginsKey = "eval-failing-origins";

const toolsOfOrigin: Readonly<Record<string, readonly FakeMcpTool[]>> = {
  [evalNotionOrigin]: fakeNotionTools,
  [fakeGmailOrigin]: fakeGmailTools,
  [fakeCalendarOrigin]: fakeCalendarTools,
};

const createFailingService = (origin: string) => {
  const server = createFakeMcpServer({
    tools: toolsOfOrigin[origin] ?? [],
    answerTool: () => textResult("The service is not available now", true),
  });
  server.speakModernEra(true);
  return server;
};

const decodeNotionPages = Schema.decodeUnknownSync(
  Schema.Array(SeedNotionPageSchema)
);

const GmailSeedSchema = Schema.Struct({
  threads: Schema.Array(Schema.Literals(fakeGmailThreadNames)),
  seededAtMillis: Schema.Number,
});

const decodeGmailSeed = Schema.decodeUnknownSync(GmailSeedSchema);

const evalGmailOf = ({
  threads,
  seededAtMillis,
}: typeof GmailSeedSchema.Type) =>
  createEvalGmail(recentGmailInbox(threads, seededAtMillis));

export class EvalMcpHub extends McpHub {
  private evalNotion: ReturnType<typeof createEvalNotion> | undefined;

  private evalGmail: ReturnType<typeof createEvalGmail> | undefined;

  private evalCalendar: ReturnType<typeof createEvalCalendar> | undefined;

  protected override readonly send: FetchFunction = async (input, init) => {
    const request = new Request(input, init);
    const { origin } = new URL(request.url);
    if (this.failingOrigins().includes(origin)) {
      return await createFailingService(origin).fetch(request);
    }
    switch (origin) {
      case evalNotionOrigin: {
        return await this.notionServer().fetch(request);
      }
      case fakeGmailOrigin: {
        return await this.gmailServer().fetch(request);
      }
      case fakeCalendarOrigin: {
        return await this.calendarServer().fetch(request);
      }
      default: {
        return new Response(`The Eval Worker has no network: ${request.url}`, {
          status: 503,
        });
      }
    }
  };

  setReadsFail(catalogId: string, readsFail: boolean) {
    const { origin } = new URL(this.entryOf(catalogId).serverUrl);
    const others = this.failingOrigins().filter(
      (failing) => failing !== origin
    );
    this.ctx.storage.kv.put(
      failingOriginsKey,
      readsFail ? [...others, origin] : others
    );
  }

  connectAfterOwnerConsent(catalogId: string) {
    return this.entryQueue.run(catalogId, () =>
      this.setup.connectAfterConsent({
        entry: this.entryOf(catalogId),
        ownerId: this.ownerName(),
        completionId: crypto.randomUUID(),
        accountLabel: undefined,
      })
    );
  }

  private entryOf(catalogId: string) {
    const entry = mcpEntryOf(this.catalog, catalogId);
    if (entry === undefined) {
      throw new Error(`The MCP Catalog has no entry ${catalogId}`);
    }
    return entry;
  }

  private failingOrigins() {
    return this.ctx.storage.kv.get<readonly string[]>(failingOriginsKey) ?? [];
  }

  useNotionPages(pages: readonly SeedNotionPage[]) {
    this.ctx.storage.kv.put(notionPagesKey, pages);
    this.evalNotion = createEvalNotion(pages);
  }

  useGmailThreads(threads: SeedGmailThreads) {
    const seed = { threads, seededAtMillis: Date.now() };
    this.ctx.storage.kv.put(gmailSeedKey, seed);
    this.evalGmail = evalGmailOf(seed);
  }

  useCalendarEvents(events: readonly EvalCalendarEvent[]) {
    this.ctx.storage.kv.put(calendarEventsKey, events);
    this.evalCalendar = createEvalCalendar(events);
  }

  private calendarServer() {
    this.evalCalendar ??= createEvalCalendar(
      this.ctx.storage.kv.get<readonly EvalCalendarEvent[]>(
        calendarEventsKey
      ) ?? []
    );
    return this.evalCalendar;
  }

  private notionServer() {
    this.evalNotion ??= createEvalNotion(
      decodeNotionPages(this.ctx.storage.kv.get(notionPagesKey) ?? [])
    );
    return this.evalNotion;
  }

  private gmailServer() {
    this.evalGmail ??= evalGmailOf(
      decodeGmailSeed(this.ctx.storage.kv.get(gmailSeedKey))
    );
    return this.evalGmail;
  }
}
