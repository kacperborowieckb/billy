import { Context } from "effect";
import type { Effect } from "effect";

import type { PageReadFailed } from "./page-read-failed.ts";

export interface PageReadRequest {
  readonly url: string;
  readonly timeoutMillis: number;
  readonly navigationTimeoutMillis: number;
}

export interface ReadPage {
  readonly markdown: string;
  readonly finalUrl: string;
  readonly browserMillis?: number;
}

export class PageReader extends Context.Service<
  PageReader,
  {
    readonly read: (
      request: PageReadRequest
    ) => Effect.Effect<ReadPage, PageReadFailed>;
  }
>()("PageReader") {}
