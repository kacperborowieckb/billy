import { validTelegramLogin } from "@repo/billy-page/bench/telegram-login";
import {
  currentPageSourcePath,
  lastPageValuesPath,
  listPagesPath,
  updatePagePath,
} from "@repo/contracts/billy-page";
import type {
  CurrentPageSource,
  LastPageValues,
  PageList,
  UpdatePageAnswer,
} from "@repo/contracts/billy-page";
import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { DeviceCredential } from "@repo/contracts/device-socket";
import { revokeDevicePath } from "@repo/contracts/devices";
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import {
  cardsShown,
  distanceSource,
  loginOf,
  logRun,
  makePageCard,
  notesSource,
  noteTexts,
  ownerWithRuns,
  pageInput,
  pageName,
  usageOf,
} from "./billy-page-flow.ts";
import {
  givesNewResult,
  newFlats,
  pageOfJob,
  searches,
} from "./billy-page-research-flow.ts";
import { pageOfRunsAndCalendar } from "./billy-page-service-flow.ts";
import { deviceClient } from "./device-client.ts";
import {
  newAddress,
  newCode,
  openSocket,
  pair,
  pairedOwner,
} from "./device-requests.ts";
import { resetJobModel, scriptJobModel } from "./fake-job-model.ts";
import { fakeMcpServer, fakeModel, resetFakes } from "./fakes.ts";
import { keepNote, noteIdOf } from "./forget-test-agent.ts";
import { finishJob } from "./job-start-flow.ts";
import { addOwner, sendToEdge } from "./telegram-requests.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";

const multiTurnTimeout = { timeout: 30_000 };

const askedBy = (
  authorization: string,
  path: string,
  body?: object | undefined
) =>
  sendToEdge(
    new Request(`https://agent.test${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": newAddress(),
        Authorization: authorization,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  );

const appOf = (device: DeviceCredential) => {
  const ask = (path: string, body?: object) =>
    askedBy(deviceAuthorizationOf(device), path, body);
  const answered = async <Answer>(path: string, body?: object) => {
    const response = await ask(path, body);
    return response.json<Answer>();
  };
  return {
    ask,
    list: () => answered<PageList>(listPagesPath),
    lastValues: (pageId: string) =>
      answered<LastPageValues>(lastPageValuesPath, { pageId }),
    currentSource: (pageId: string, source: string) =>
      answered<CurrentPageSource>(currentPageSourcePath, {
        pageId,
        version: 1,
        source,
      }),
    update: (pageId: string) =>
      answered<UpdatePageAnswer>(updatePagePath, { pageId }),
    everyAnswer: async (pageId: string) => {
      const responses = await Promise.all([
        ask(listPagesPath),
        ask(lastPageValuesPath, { pageId }),
        ask(currentPageSourcePath, { pageId, version: 1, source: "runs" }),
        ask(updatePagePath, { pageId }),
      ]);
      return Promise.all(
        responses.map(async (response) => ({
          status: response.status,
          body: await response.json(),
        }))
      );
    },
  };
};

const notAllowed = { status: 401, body: { refusal: "not_allowed" } };

const everyRouteRefused = [notAllowed, notAllowed, notAllowed, notAllowed];

const pairedApp = async (ownerId: string) => {
  const device = await pair(await newCode(ownerId));
  return { device, ...appOf(device) };
};

const ownerWithPageAndApp = async (userId: number) => {
  const owner = await ownerWithRuns(userId);
  await logRun(userId, owner.runId, "8 km");
  const pageId = await makePageCard(
    userId,
    pageInput([distanceSource(owner.runId)])
  );
  return { ...owner, pageId, app: await pairedApp(owner.ownerId) };
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

const idsOf = ({ pages }: PageList) => pages.map((page) => page.pageId);

describe("a page in the app", multiTurnTimeout, () => {
  it("opens from its card, and shows a new log at the next open with no model call", async () => {
    const { userId, ownerId, runId, pageId } =
      await ownerWithPageAndApp(1_167_001);
    const client = await deviceClient(ownerId);
    const { items } = await client.read({ _tag: "ReadNewest" });
    client.socket.close();
    expect(items.at(-1)).toMatchObject({
      _tag: "BillyDocument",
      caption: pageName,
      pageId,
    });

    const app = appOf(client.device);
    await logRun(userId, runId, "5 km");
    const modelCalls = fakeModel.doGenerateCalls.length;
    const usage = await usageOf(ownerId);

    const last = await app.lastValues(pageId);
    const current = await app.currentSource(pageId, "runs");

    expect(last.drawing.sources["runs"]?.data).toMatchObject({
      result: { value: 8 },
    });
    expect(current.source.data).toMatchObject({ result: { value: 13 } });
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
    expect(await usageOf(ownerId)).toEqual(usage);
  });

  it("shows a connected service, and its last value with the reason when it fails", async () => {
    const { ownerId, pageId } = await pageOfRunsAndCalendar(1_167_003);
    const app = await pairedApp(ownerId);

    const last = await app.lastValues(pageId);
    expect(last.drawing.sources["week"]).toMatchObject({
      label: "Calendar",
      data: { events: ["Dentist"] },
    });
    const current = await app.currentSource(pageId, "week");
    expect(current.source.data).toEqual({ events: ["Dentist", "Swim"] });
    expect(current.source).not.toHaveProperty("problem");

    fakeMcpServer.beUnavailable(true);
    const failed = await app.currentSource(pageId, "week");
    const runs = await app.currentSource(pageId, "runs");

    expect(failed.source).toEqual({
      ...current.source,
      problem: "Test server did not give an answer now.",
    });
    expect(runs.source.data).toMatchObject({ result: { value: 13 } });
    expect(runs.source).not.toHaveProperty("problem");
  });

  it("updates a page from research, and shows the new result and its date", async () => {
    const userId = 1_169_301;
    const ownerId = await addOwner(userId);
    const pageId = await pageOfJob(userId);
    const app = await pairedApp(ownerId);
    const before = await app.lastValues(pageId);
    expect(before.update).toEqual({ status: "ready" });
    scriptJobModel([
      searches,
      givesNewResult(),
      finishJob("The flats are new."),
    ]);

    expect(await app.update(pageId)).toEqual({ update: { status: "running" } });
    await cardsShown(2);

    const after = await app.lastValues(pageId);
    const [old, current] = [before, after].map(
      ({ drawing }) => drawing.sources["found"]
    );
    expect(after.update).toEqual({ status: "ready" });
    expect(current?.data).toEqual(newFlats);
    expect((current?.readAt ?? "") > (old?.readAt ?? "")).toBe(true);
  });

  it("lists the pages with the last used first", async () => {
    const { userId, runId, pageId, app } = await ownerWithPageAndApp(1_167_002);
    const newer = await makePageCard(userId, {
      ...pageInput([distanceSource(runId)]),
      name: "Week",
    });
    expect(idsOf(await app.list())).toEqual([newer, pageId]);

    await app.lastValues(pageId);

    const list = await app.list();
    expect(idsOf(list)).toEqual([pageId, newer]);
    expect(list.pages[0]).toEqual({
      pageId,
      name: pageName,
      lastUsedAt: expect.any(String),
    });
  });
});

describe("who can open a page in the app", multiTurnTimeout, () => {
  it("refuses a revoked Device on each route", async () => {
    const { pageId, app } = await ownerWithPageAndApp(1_167_010);
    expect(idsOf(await app.list())).toEqual([pageId]);
    const revoked = await app.ask(revokeDevicePath, {
      deviceId: app.device.deviceId,
    });
    expect(revoked.status).toBe(200);

    expect(await app.everyAnswer(pageId)).toEqual(everyRouteRefused);
  });

  it("refuses a suspended Owner on each route", async () => {
    const { ownerId, pageId, app } = await ownerWithPageAndApp(1_167_011);
    await env.DIRECTORY.prepare(
      "UPDATE owners SET status = 'suspended' WHERE owner_id = ?"
    )
      .bind(ownerId)
      .run();

    expect(await app.everyAnswer(pageId)).toEqual(everyRouteRefused);
  });

  it("refuses a wrong device secret, and gives another Owner no page", async () => {
    const { pageId, app } = await ownerWithPageAndApp(1_167_012);
    const { device: otherDevice } = await pairedOwner(1_167_013);

    const wrongSecret = appOf({
      ...app.device,
      deviceSecret: otherDevice.deviceSecret,
    });
    expect(await wrongSecret.everyAnswer(pageId)).toEqual(everyRouteRefused);
    expect(await appOf(otherDevice).everyAnswer(pageId)).toEqual([
      { status: 200, body: { pages: [] } },
      { status: 404, body: { refusal: "no_such_page" } },
      { status: 404, body: { refusal: "no_such_page" } },
      { status: 404, body: { refusal: "no_such_page" } },
    ]);
  });

  it("gives no list for the login data of Telegram", async () => {
    const { userId } = await ownerWithPageAndApp(1_167_014);
    const login = await validTelegramLogin(loginOf(userId));

    const response = await askedBy(`tma ${login}`, listPagesPath);

    expect(response.status).toBe(401);
  });
});

describe("Forget and the pages on the phone", multiTurnTimeout, () => {
  it("gives a Device a new transcript revision after a Forget of a record that a page showed", async () => {
    const { userId, ownerId } = await ownerWithRuns(1_167_020);
    await keepNote(ownerId, "Ana prefers falcons", "note-secret");
    await makePageCard(userId, pageInput([notesSource(noteTexts)]));
    const noteId = await noteIdOf(ownerId, "Ana prefers falcons");
    const card = await askToForget(userId, ownerId, { noteIds: [noteId] });
    const device = await pair(await newCode(ownerId));
    const before = await openSocket(device);
    expect(await before.connected).not.toHaveProperty("transcriptRevision");
    before.socket.close();

    await approveForget(userId, card);

    const after = await openSocket(device);
    after.socket.close();
    expect(await after.connected).toMatchObject({
      _tag: "Connected",
      transcriptRevision: expect.any(String),
    });
  });
});
