import { openPagePath } from "@repo/contracts/billy-page";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { noPageFoundNext } from "../src/billy-page/billy-pages-messages.ts";
import {
  pageListLimit,
  allPagesListLimit,
} from "../src/billy-page/page-list-limits.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import { callPages, cardsShown } from "./billy-page-flow.ts";
import { ownerWithPages, shownIdsOf } from "./billy-page-set-flow.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { say } from "./mcp-approval-flow.ts";
import { lastToolResult, sqlIn } from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { sentTexts } from "./trigger-flow.ts";

const multiTurnTimeout = { timeout: 60_000 };

const oldPageName = "Wycieczka do Łodzi";

const manyNames = [
  oldPageName,
  ...Array.from({ length: 198 }, (_, index) => `Report ${index + 1}`),
];

interface ListAnswer {
  readonly value: {
    readonly pages: readonly { readonly pageId: string }[];
    readonly total: number;
    readonly next?: string;
  };
}

const listed = async (userId: number, input: Record<string, unknown> = {}) => {
  await callPages(userId, { op: "list", ...input });
  const { value } = lastToolResult() as unknown as ListAnswer;
  return { ...value, ids: value.pages.map(({ pageId }) => pageId) };
};

let lastUserId = 1_212_000;

const nextUserId = () => {
  lastUserId += 1;
  return lastUserId;
};

const usedAt = (ownerId: string, pageId: string, openedAt: string) =>
  sqlIn(
    ownerId,
    "UPDATE billy_pages SET last_opened_at = ? WHERE page_id = ?",
    openedAt,
    pageId
  );

const madeLongAgo = (ownerId: string, pageId: string) =>
  sqlIn(
    ownerId,
    "UPDATE billy_page_versions SET created_at = '2020-01-01T00:00:00.000Z' WHERE page_id = ?",
    pageId
  );

beforeEach(resetFakes);

describe("a list of 200 pages", multiTurnTimeout, () => {
  it("gives the few that were used last, and says how many more there are", async () => {
    const { userId, ownerId, otherIds } = await ownerWithPages(
      1_205_001,
      manyNames
    );
    const [, second = "", third = ""] = otherIds;
    await usedAt(ownerId, second, "2099-01-01T00:00:00.000Z");
    await usedAt(ownerId, third, "2099-01-02T00:00:00.000Z");

    const { ids, total, next } = await listed(userId);

    expect(ids).toHaveLength(pageListLimit);
    expect(ids.slice(0, 2)).toEqual([third, second]);
    expect(total).toBe(200);
    expect(next).toContain("195 more pages");
  });

  it("finds a page that was not used for a long time by its words", async () => {
    const { userId, ownerId, otherIds } = await ownerWithPages(
      1_205_002,
      manyNames
    );
    const [oldId = ""] = otherIds;
    await madeLongAgo(ownerId, oldId);

    const { ids, total, next } = await listed(userId, {
      words: "strona lodz",
    });

    expect(ids).toEqual([oldId]);
    expect(total).toBe(1);
    expect(next).toBeUndefined();
    expect(await listed(userId, { words: "garden" })).toMatchObject({
      ids: [],
      total: 0,
      next: noPageFoundNext,
    });
  });

  it("says how to get the rest when more pages have the words", async () => {
    const { userId } = await ownerWithPages(1_205_006, manyNames);

    const { ids, total, next } = await listed(userId, { words: "report" });

    expect(ids).toHaveLength(pageListLimit);
    expect(total).toBe(198);
    expect(next).toContain("the same words and offset 5");
  });

  it("names 5 pages in the facts for a new page, first the old one with the words of the request", async () => {
    const { userId, ownerId, otherIds } = await ownerWithPages(
      1_205_007,
      manyNames
    );
    const [oldId = ""] = otherIds;
    await madeLongAgo(ownerId, oldId);

    await callPages(userId, {
      op: "prepare",
      request: "Koszt wycieczki do Łodzi, also the hotel of each day",
    });

    const facts = JSON.stringify(lastToolResult());
    expect(facts.match(/pageId [\da-f]{8}-/gu)).toHaveLength(pageListLimit);
    expect(facts).toContain(`pageId ${oldId}`);
    expect(facts).toContain("195 more pages are there");
  });

  it("reaches each page for a set, and never gives more than the limit in one call", async () => {
    const { userId, ownerId } = await ownerWithPages(1_205_003, manyNames);

    const first = await listed(userId, { all: true });
    const second = await listed(userId, {
      all: true,
      offset: 50,
    });
    const third = await listed(userId, {
      all: true,
      offset: 100,
    });
    const last = await listed(userId, { all: true, offset: 150 });

    expect(first.ids).toHaveLength(allPagesListLimit);
    expect(first.next).toContain(`offset ${allPagesListLimit}`);
    expect(last.next).toBeUndefined();
    expect(
      [first, second, third, last].flatMap(({ ids }) => ids).toSorted()
    ).toEqual(await shownIdsOf(ownerId));
  });

  it("deletes all but one in one call after it read the whole list", async () => {
    const { userId, ownerId, heartId } = await ownerWithPages(
      1_205_004,
      manyNames
    );
    const all = await shownIdsOf(ownerId);
    const ids = all.filter((id) => id !== heartId);

    await callPages(userId, { op: "delete", pageIds: ids });

    expect(await shownIdsOf(ownerId)).toEqual([heartId]);
    expect(lastToolResult()).toMatchObject({
      value: { pagesDeleted: 199, pagesLeft: 1 },
    });
  });
});

const sevenNames = [
  "Garden",
  "Sleep",
  "Books",
  "Flats",
  "Coffee",
  "Water",
  "Spanish",
];

const textCards = () =>
  fakeTelegram.sent.filter(({ body }) =>
    JSON.stringify(body).includes(`${openPagePath}?`)
  );

const textCardsShown = (count: number) =>
  vi.waitFor(() => expect(textCards()).toHaveLength(count));

const sendPages = async (
  userId: number,
  text: string,
  calls: readonly { readonly pageId: string; readonly askedWith?: string }[]
) => {
  scriptModel([
    {
      callTools: calls.map((call) => ({
        tool: billyPagesToolName,
        input: { op: "send", ...call },
      })),
    },
    { say: "Some pages come." },
  ]);
  await say(userId, text, fakeTelegram.sent.length);
};

describe("the cards of one reply", multiTurnTimeout, () => {
  it.each([
    { text: "send me my pages", askedWith: undefined, cards: 5 },
    { text: "send me my pages", askedWith: "all", cards: 5 },
    { text: "send me all my pages", askedWith: undefined, cards: 5 },
    { text: "send me all my pages", askedWith: "all", cards: 7 },
    { text: "wyślij mi wszystkie strony", askedWith: "wszystkie", cards: 7 },
    {
      text: "send Garden, Sleep, Books, Flats, Coffee, Water, and Spanish",
      askedWith: undefined,
      cards: 7,
    },
  ])(
    "are $cards for '$text' with the word $askedWith",
    async ({ text, askedWith, cards }) => {
      const userId = nextUserId();
      const { otherIds } = await ownerWithPages(userId, sevenNames);

      await sendPages(
        userId,
        text,
        otherIds.map((pageId) => ({
          pageId,
          ...(askedWith === undefined ? {} : { askedWith }),
        }))
      );

      await textCardsShown(cards);
      expect(JSON.stringify(lastToolResult())).toContain(
        cards === pageListLimit ? "3 more pages are there" : "sent_next"
      );
    }
  );

  it("can have the same page again, and start again at the next message", async () => {
    const userId = nextUserId();
    const { otherIds } = await ownerWithPages(userId, sevenNames);
    const [first = "", ...others] = otherIds;
    const fivePages = [first, ...others.slice(0, 4)];

    await sendPages(
      userId,
      "send me my pages",
      [...fivePages, first].map((pageId) => ({ pageId }))
    );
    expect(lastToolResult()).toMatchObject({
      value: { status: "sent_next" },
    });
    await textCardsShown(5);

    await sendPages(
      userId,
      "send me the others",
      others.slice(4).map((pageId) => ({ pageId }))
    );
    await textCardsShown(7);
  });
});

describe(
  "a page that Billy wants to send with only a reaction",
  multiTurnTimeout,
  () => {
    it("comes as a card after a sentence", async () => {
      const { userId, heartId } = await ownerWithPages(1_205_005, []);
      scriptModel([
        {
          callTool: billyPagesToolName,
          input: { op: "send", pageId: heartId },
        },
        { callTool: reactToolName, input: { emoji: "👍" } },
        { say: "This page shows your heart rate." },
      ]);

      await telegramWebhook(
        textUpdate({ fromUserId: userId, text: "send me the heart page" })
      );

      const cards = await cardsShown(2);
      expect(cards.at(-1)?.buttons?.[0]?.web_app?.url).toContain(heartId);
      expect(sentTexts().at(-1)).toBe("This page shows your heart rate.");
      expect(fakeTelegram.reactions).toEqual([]);
    });
  }
);
