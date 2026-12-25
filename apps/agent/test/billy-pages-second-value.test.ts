import { beforeEach, describe, expect, it } from "vitest";

import { samePageMessage } from "../src/billy-page/change-page.ts";
import {
  alsoKeysMessageOf,
  alsoNeedsEntryMessageOf,
  alsoNeedsGroupsMessageOf,
  typedDaysMessageOf,
} from "../src/billy-page/page-query.ts";
import { changeCall, shownPageOf } from "./billy-page-change-flow.ts";
import {
  cardsShown,
  distanceSource,
  logRun,
  makePageCard,
  notesSource,
  noteTexts,
  openPage,
  ownerWithRuns,
  pageCards,
  pageInput,
} from "./billy-page-flow.ts";
import { pageLooks, scriptPageLooks } from "./fake-page-look-model.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { say } from "./mcp-approval-flow.ts";
import { lastToolResult } from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 30_000 };

const refusal = () => JSON.stringify(lastToolResult());

const asShown = (message: string) => JSON.stringify(message).slice(1, -1);

const oneValue =
  '<billy-table of="runs.result.groups" label="Runs"><billy-column of="group" label="Month"></billy-column><billy-column of="value" label="Distance, km"></billy-column></billy-table>';

const twoValues = oneValue.replace(
  "</billy-table>",
  '<billy-column of="longest" label="Longest, km"></billy-column></billy-table>'
);

const longest = { key: "longest", aggregate: "max", field: "distance" };

const byMonth = (routineId: string, more: Record<string, unknown> = {}) => {
  const source = distanceSource(routineId);
  return {
    ...source,
    query: { ...source.query, groupBy: { period: "month" }, ...more },
  };
};

const ownerWithTable = async (userId: number) => {
  const owner = await ownerWithRuns(userId);
  await logRun(userId, owner.runId, "8 km");
  await logRun(userId, owner.runId, "5 km");
  const pageId = await makePageCard(
    userId,
    pageInput([byMonth(owner.runId)], oneValue)
  );
  return { ...owner, pageId };
};

const asksForMore = async (
  userId: number,
  calls: readonly ReturnType<typeof changeCall>[]
) => {
  scriptModel([...calls, { say: "The page shows both." }]);
  await say(userId, "add the longest run too", fakeTelegram.sent.length);
};

beforeEach(resetFakes);

describe("a second value for each row of a page", multiTurnTimeout, () => {
  it("comes into the same list, at the change and at each open", async () => {
    const { userId, runId, pageId } = await ownerWithTable(1_206_001);
    const cards = pageCards().length;

    await asksForMore(userId, [
      changeCall(pageId, {
        layout: twoValues,
        sources: [byMonth(runId, { also: [longest] })],
      }),
    ]);
    await cardsShown(cards + 1);
    await logRun(userId, runId, "13 km");
    const { last, current } = await openPage(userId, pageId);

    expect(await shownPageOf(userId, pageId)).toMatchObject({ version: 2 });
    expect(last["runs"]).toMatchObject({
      data: { result: { groups: [{ value: 13, longest: 8 }] } },
    });
    expect(current["runs"]).toMatchObject({
      data: { result: { groups: [{ value: 26, longest: 13 }] } },
    });
  });

  it("is refused with no groups, with a key that is taken, and with a typed day", async () => {
    const { userId, runId, pageId } = await ownerWithTable(1_206_002);
    const refusalOf = async (source: Record<string, unknown>) => {
      await asksForMore(userId, [
        changeCall(pageId, { layout: twoValues, sources: [source] }),
      ]);
      return refusal();
    };
    const { query, ...source } = distanceSource(runId);

    expect(
      await refusalOf({ ...source, query: { ...query, also: [longest] } })
    ).toContain(asShown(alsoNeedsGroupsMessageOf("runs")));
    expect(
      await refusalOf(
        byMonth(runId, {
          also: [longest, longest, { ...longest, key: "value" }],
        })
      )
    ).toContain(asShown(alsoKeysMessageOf("runs", ["longest", "value"])));
    expect(
      await refusalOf(
        byMonth(runId, { also: [{ key: "longest", field: "distance" }] })
      )
    ).toContain(asShown(alsoNeedsEntryMessageOf("runs", ["longest"])));
    expect(
      await refusalOf(
        byMonth(runId, {
          aggregate: "max",
          also: [{ key: "longest", field: "distance", from: "{{week}}" }],
        })
      )
    ).toContain(asShown(alsoNeedsEntryMessageOf("runs", ["longest"])));
    expect(
      await refusalOf(
        byMonth(runId, { also: [{ ...longest, from: "2026-12-01" }] })
      )
    ).toContain(asShown(typedDaysMessageOf("runs", ["2026-12-01"])));
  });
});

describe("a change with no difference", multiTurnTimeout, () => {
  it("is refused before the look and uses no repair", async () => {
    const { userId, runId, pageId } = await ownerWithTable(1_206_003);
    const looks = pageLooks().length;
    const cards = pageCards().length;
    const cut = { problems: ["The table is cut off."] };
    scriptPageLooks([cut, cut, { problems: [] }]);
    const good = changeCall(pageId, {
      layout: twoValues,
      sources: [byMonth(runId, { also: [longest] })],
    });

    await asksForMore(userId, [
      good,
      good,
      changeCall(pageId, { layout: oneValue, sources: [byMonth(runId)] }),
      good,
    ]);
    await cardsShown(cards + 1);

    expect(pageLooks()).toHaveLength(looks + 3);
    expect(await shownPageOf(userId, pageId)).toMatchObject({ version: 2 });
  });

  it("is also one with a new source that the layout does not name, and a new name is a difference", async () => {
    const { userId, pageId } = await ownerWithTable(1_206_004);
    const looks = pageLooks().length;
    const kept = { kind: "kept", name: "runs" };

    await asksForMore(userId, [
      changeCall(pageId, { sources: [kept, notesSource(noteTexts)] }),
    ]);

    expect(refusal()).toContain(asShown(samePageMessage));
    expect(pageLooks()).toHaveLength(looks);

    await asksForMore(userId, [
      changeCall(pageId, { name: "Runs", sources: [kept] }),
    ]);

    expect(await shownPageOf(userId, pageId)).toMatchObject({
      version: 2,
      name: "Runs",
    });
  });
});
