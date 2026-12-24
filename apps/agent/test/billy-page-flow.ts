import { validTelegramLogin } from "@repo/billy-page/bench/telegram-login";
import type {
  CurrentPageSource,
  LastPageValues,
  PageCopyForm,
  SharePageAnswer,
} from "@repo/contracts/billy-page";
import {
  currentPageSourcePath,
  lastPageValuesPath,
  openPagePath,
  sharePagePath,
  pageIdParameter,
} from "@repo/contracts/billy-page";
import { env } from "cloudflare:test";
import { vi } from "vitest";

import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { fakeTelegram, scriptModel } from "./fakes.ts";
import { say } from "./mcp-approval-flow.ts";
import {
  callRoutineTool,
  localClockMinutesAgo,
  ownerInWarsaw,
  routineIdNamed,
  setUpRoutine,
  sqlIn,
} from "./routine-flow.ts";
import { sendToEdge } from "./telegram-requests.ts";

export const pageName = "Marathon";

export const cardReply = "The page shows your runs.";

export const ownerWithRuns = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await setUpRoutine(userId, {
    name: "Run",
    checkInTime: localClockMinutesAgo(-60),
    fields: [{ key: "distance", type: "number", unit: "km" }],
  });
  return { userId, ownerId, runId: await routineIdNamed(ownerId, "Run") };
};

export const logRun = (userId: number, routineId: string, distance: string) =>
  callRoutineTool(userId, `ran ${distance}`, {
    op: "log",
    values: { entries: [{ routineId, values: { distance } }] },
  });

export const distanceSource = (routineId: string) => ({
  kind: "query",
  name: "runs",
  label: "All runs",
  routineId,
  query: { aggregate: "sum", field: "distance" },
});

export const notesSource = (script: string) => ({
  kind: "script",
  name: "notes",
  label: "Your Notes",
  sources: { notes: true },
  script,
});

export const noteTexts =
  "async function run(api) { return { values: { texts: (await api.notes()).map((note) => note.text) } }; }";

export const pageRequest = "Show my runs on a page";

export const pageInput = (
  sources: readonly object[],
  layout = '<h1>Marathon</h1><billy-number of="runs.result.value" label="Distance" unit="km"></billy-number>'
) => ({
  op: "make",
  request: pageRequest,
  name: pageName,
  locale: "en-GB",
  layout,
  sources,
});

export const callPages = async (
  userId: number,
  input: Record<string, unknown>,
  reply = cardReply
) => {
  scriptModel([{ callTool: billyPagesToolName, input }, { say: reply }]);
  await say(userId, "show my runs on a page", fakeTelegram.sent.length);
};

export const pageCards = () =>
  fakeTelegram.photos.filter(({ buttons }) => buttons !== undefined);

export const cardsShown = (count: number) =>
  vi.waitFor(
    () => {
      const cards = pageCards();
      if (cards.length !== count) {
        throw new Error(`${cards.length} cards were sent, not ${count}`);
      }
      return cards;
    },
    { timeout: 10_000 }
  );

export const makePageCard = async (
  userId: number,
  input: Record<string, unknown>
) => {
  const before = pageCards().length;
  await callPages(userId, input);
  const cards = await cardsShown(before + 1);
  const url = new URL(cards.at(-1)?.buttons?.[0]?.web_app?.url ?? "");
  return url.searchParams.get(pageIdParameter) ?? "";
};

export const loginOf = (telegramUserId: number) => ({
  telegramUserId,
  botToken: env.TELEGRAM_BOT_TOKEN,
  signedAt: new Date(),
});

export const openRequest = (
  loginData: string | undefined,
  path: string,
  body: object
) =>
  sendToEdge(
    new Request(`https://agent.test${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": crypto.randomUUID(),
        ...(loginData === undefined
          ? {}
          : { Authorization: `tma ${loginData}` }),
      },
      body: JSON.stringify(body),
    })
  );

export const shellRequest = (pageId: string) =>
  sendToEdge(
    new Request(
      `https://agent.test${openPagePath}?${pageIdParameter}=${pageId}`
    )
  );

const answeredTo = async (telegramUserId: number, path: string, body: object) =>
  openRequest(await validTelegramLogin(loginOf(telegramUserId)), path, body);

export const lastValuesOf = async (telegramUserId: number, pageId: string) => {
  const response = await answeredTo(telegramUserId, lastPageValuesPath, {
    pageId,
  });
  return response.json<LastPageValues>();
};

export const currentSourceOf = async (
  telegramUserId: number,
  body: {
    readonly pageId: string;
    readonly version: number;
    readonly source: string;
  }
) => {
  const response = await answeredTo(
    telegramUserId,
    currentPageSourcePath,
    body
  );
  return response.json<CurrentPageSource>();
};

export const shareRequestOf = (
  { pageId, version, drawing }: LastPageValues,
  form: PageCopyForm
) => ({
  pageId,
  version,
  form,
  shown: Object.fromEntries(
    Object.entries(drawing.sources).map(([name, { readAt, problem }]) => [
      name,
      { readAt, problem },
    ])
  ),
});

export const shareInTelegram = async (
  telegramUserId: number,
  shown: LastPageValues,
  form: PageCopyForm
) => {
  const response = await answeredTo(
    telegramUserId,
    sharePagePath,
    shareRequestOf(shown, form)
  );
  return response.json<SharePageAnswer>();
};

export const openPage = async (telegramUserId: number, pageId: string) => {
  const last = await lastValuesOf(telegramUserId, pageId);
  const names = Object.keys(last.drawing.sources);
  const current = await Promise.all(
    names.map(async (source) => {
      const answer = await currentSourceOf(telegramUserId, {
        pageId,
        version: last.version,
        source,
      });
      return [source, answer.source] as const;
    })
  );
  return { last: last.drawing.sources, current: Object.fromEntries(current) };
};

export const usageOf = (ownerId: string) =>
  sqlIn<{ task: string; model_id: string | null }>(
    ownerId,
    "SELECT task, model_id FROM model_usage ORDER BY rowid"
  );
