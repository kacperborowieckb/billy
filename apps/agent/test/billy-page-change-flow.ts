import { expect } from "vitest";

import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { changesToolName } from "../src/receipt/changes-tool-names.ts";
import { cardsShown, lastValuesOf, pageCards } from "./billy-page-flow.ts";
import {
  makesResearchPage,
  pageOfJob,
  searches,
} from "./billy-page-research-flow.ts";
import { fakeTelegram, scriptModel } from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import { finishJob } from "./job-start-flow.ts";
import { say } from "./mcp-approval-flow.ts";
import { addOwner } from "./telegram-requests.ts";

export const removeSecond = "remove the second one";

const flat = (name: string, price: number) => ({ name, price });

export const twoFlats = {
  flats: [flat("Flat by the park", 2800), flat("Flat by the lake", 3100)],
};

export const firstFlat = { flats: [flat("Flat by the park", 2800)] };

export const withoutSecond = {
  sources: [{ kind: "kept", name: "found", leaveOut: ["flats.1"] }],
};

export const ownerWithFlats = async (userId: number) => {
  const ownerId = await addOwner(userId);
  const pageId = await pageOfJob(userId, [
    searches,
    makesResearchPage(twoFlats),
    finishJob("The page compares the flats."),
  ]);
  return { userId, ownerId, pageId };
};

export const changeCall = (
  pageId: string,
  change: Record<string, unknown>
) => ({
  callTool: billyPagesToolName,
  input: { op: "change", pageId, request: "The page of before", ...change },
});

export const changesPage = async (
  userId: number,
  pageId: string,
  change: Record<string, unknown>
) => {
  const cards = pageCards().length;
  scriptModel([changeCall(pageId, change), { say: "The page shows less." }]);
  await say(userId, removeSecond, fakeTelegram.sent.length);
  await cardsShown(cards + 1);
};

export const lastUndoOf = async (ownerId: string) => {
  const [change] = await rowsOf<{ sequence: number }>(
    ownerId,
    "SELECT sequence FROM receipt_undos WHERE undone_at IS NULL ORDER BY sequence DESC LIMIT 1"
  );
  return `u${change?.sequence}`;
};

export const undoesLast = async (userId: number, ownerId: string) => {
  scriptModel([
    {
      callTool: changesToolName,
      input: { op: "undo", itemId: await lastUndoOf(ownerId) },
    },
    { say: "It is back." },
  ]);
  await say(userId, "undo that", fakeTelegram.sent.length);
};

export const deletesPage = async (userId: number, pageId: string) => {
  scriptModel([
    { callTool: billyPagesToolName, input: { op: "delete", pageId } },
    { say: "The page is gone." },
  ]);
  await say(userId, "delete that page", fakeTelegram.sent.length);
};

export const shownPageOf = async (userId: number, pageId: string) => {
  const { version, drawing } = await lastValuesOf(userId, pageId);
  return { version, name: drawing.name, found: drawing.sources["found"]?.data };
};

export const expectGone = async (userId: number, pageId: string) =>
  expect(await lastValuesOf(userId, pageId)).toEqual({
    refusal: "no_such_page",
  });
