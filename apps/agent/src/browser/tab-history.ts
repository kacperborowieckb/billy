import { Schema } from "effect";

import { BrowserFailed } from "./browser-failed.ts";
import { blankPage } from "./page-target.ts";

const HistorySchema = Schema.Struct({
  currentIndex: Schema.Number,
  entries: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      url: Schema.String,
      title: Schema.String,
    })
  ),
});

type SendToTab = (
  method: string,
  params?: Record<string, unknown>
) => Promise<unknown>;

export class TabHistory {
  readonly #send: SendToTab;
  readonly #errorPages = new Set<number>();

  constructor(send: SendToTab) {
    this.#send = send;
  }

  async currentPage() {
    const { currentIndex, entries } = await this.#read();
    return entries[currentIndex] ?? { id: -1, url: blankPage, title: "" };
  }

  markErrorPage(id: number) {
    this.#errorPages.add(id);
  }

  async back() {
    const { currentIndex, entries } = await this.#read();
    const earlier = entries
      .slice(0, currentIndex)
      .findLast(
        ({ id, url }) => url !== blankPage && !this.#errorPages.has(id)
      );
    if (earlier === undefined) {
      throw new BrowserFailed({
        reason: "no_earlier_page",
        detail: "this is the first page",
      });
    }
    await this.#send("Page.navigateToHistoryEntry", { entryId: earlier.id });
  }

  async #read() {
    return Schema.decodeUnknownSync(HistorySchema)(
      await this.#send("Page.getNavigationHistory")
    );
  }
}
