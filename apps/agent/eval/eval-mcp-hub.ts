import { Schema } from "effect";

import { fakeCalendarOrigin } from "../control/mcp-flow/fake-calendar.ts";
import { fakeGmailOrigin } from "../control/mcp-flow/fake-gmail.ts";
import { McpHub } from "../src/mcp/mcp-hub.ts";
import type { FetchFunction } from "../src/mcp/mcp-outbound-guard.ts";
import { createEvalCalendar } from "./eval-calendar.ts";
import type { EvalCalendarEvent } from "./eval-calendar.ts";
import {
  SeedGmailThreadsSchema,
  SeedNotionPageSchema,
} from "./eval-contract.ts";
import type { SeedGmailThreads, SeedNotionPage } from "./eval-contract.ts";
import { createEvalGmail, recentGmailInbox } from "./eval-gmail.ts";
import { createEvalNotion, evalNotionOrigin } from "./eval-notion.ts";

const notionPagesKey = "eval-notion-pages";

const gmailSeedKey = "eval-gmail";

const calendarEventsKey = "eval-calendar-events";

const decodeNotionPages = Schema.decodeUnknownSync(
  Schema.Array(SeedNotionPageSchema)
);

const GmailSeedSchema = Schema.Struct({
  threads: SeedGmailThreadsSchema,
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
    switch (new URL(request.url).origin) {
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
