import {
  openLiveViewPath,
  stopLiveViewPath,
  watchLiveViewPath,
} from "@repo/contracts/live-view";
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { smsCode } from "../browser-trial/booking-site/booking-site.ts";
import { testSitePath } from "../browser-trial/test-site/test-site.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import {
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { everyStoreText } from "./forget-test-agent.ts";
import {
  cardNumber,
  endQuietly,
  keepWorking,
  offerForm,
  ownerDetails,
  prepareBooking,
  receivedForms,
  rowsOf,
  sentTexts,
  startFormJob,
  step,
  tap,
  turnOn,
  waitFor,
  waitForJobEnd,
  waitForText,
  write,
} from "./form-card-flow.ts";
import {
  answerTo,
  askLiveView,
  liveViewUrlOf,
  loginChangedTo,
  loginOf,
  loginOfOtherBot,
  oldLoginOf,
  shownJobId,
  textInView,
  Viewer,
  viewerOf,
} from "./live-view-flow.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const flatsUrl = `https://site.test${testSitePath}/flats`;
const flat = "Flat by the park: 2 rooms, 2800 zł";
const endedText =
  "This work ended. If it has a result, the result is in the chat.";
const stoppedText = "This work was stopped.";

const logged: string[] = [];

beforeEach(() => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
  logged.length = 0;
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
      logged.push(JSON.stringify(parts));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  resetJobModel();
  fakeOwnerBrowser.reset();
});

const flatsJob: readonly ScriptedJobStep[] = [
  step(runBrowserTaskToolName, {
    goal: "Find it on the site",
    startUrl: flatsUrl,
    locale: "en-GB",
  }),
  step("type_text", { element: 1, text: "3000" }),
  step("click", { element: 3 }),
  step("finish", { result: "found", quotes: [flat], answer: "2800 zł." }),
  step(finishJobToolName, { result: "One flat fits." }),
];

const startFlatsJob = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  scriptJobModel(flatsJob);
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: "I am on it." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "Look at the flats" })
  );
  await waitForText("I am on it.");
  return ownerId;
};

type Held = ReturnType<typeof fakeOwnerBrowser.holdNext>;

const isHeldAt = (held: Held) =>
  waitFor(() => expect(held.hasArrived()).toBe(true));

const jobStatusOf = async (ownerId: string) => {
  const [job] = await rowsOf(ownerId, "SELECT status FROM background_jobs");
  return job?.["status"];
};

const waitForInstanceEnd = (ownerId: string) =>
  waitFor(async () => {
    const [job] = await rowsOf(
      ownerId,
      "SELECT instance_deleted_at FROM background_jobs"
    );
    expect(job?.["instance_deleted_at"]).not.toBeNull();
  });

const viewWhere = (viewer: Viewer, part: string) =>
  waitFor(async () => {
    const view = await viewer.next();
    expect(JSON.stringify(view)).toContain(part);
    return view;
  });

const offered = [...prepareBooking(), offerForm(1), keepWorking];

const startHeldForm = async (telegramUserId: number) => {
  const ownerId = await startFormJob(telegramUserId, [
    ...offered,
    endQuietly(1),
  ]);
  return { ownerId, card: await cardNumber(1) };
};

const suspend = (ownerId: string) =>
  env.DIRECTORY.prepare(
    "UPDATE owners SET status = 'suspended' WHERE owner_id = ?"
  )
    .bind(ownerId)
    .run();

const notAllowed = { status: 401, body: { refusal: "not_allowed" } };
const noSuchJob = { status: 404, body: { refusal: "no_such_job" } };

const heldMillisOf = async (telegramUserId: number, isWatched: boolean) => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
  fakeOwnerBrowser.pageHoldMillis = 3000;
  await startHeldForm(telegramUserId);
  const heldAt = Date.now();
  const viewer = await viewerOf(telegramUserId);
  const closed = waitFor(() => expect(fakeOwnerBrowser.running).toBe(0)).then(
    () => Date.now() - heldAt
  );
  if (isWatched) {
    expect(await viewer.next()).toMatchObject({ _tag: "Live" });
    await viewWhere(viewer, "NoBrowser");
  }
  const heldMillis = await closed;
  expect(await viewer.next()).toMatchObject({ _tag: "NoBrowser" });
  expect(fakeOwnerBrowser).toMatchObject({ starts: 1, running: 0 });
  return heldMillis;
};

describe("The live view in Telegram", { timeout: 60_000 }, () => {
  it("opens with Show me, follows the running task with a line about the step, and ends with the work", async () => {
    const click = fakeOwnerBrowser.holdNext("Click");
    await startFlatsJob(9971);
    await isHeldAt(click);
    const [button] =
      fakeTelegram.sent[0]?.body.reply_markup?.inline_keyboard.flat() ?? [];
    expect(button).toEqual({
      text: "Show me",
      web_app: { url: liveViewUrlOf(shownJobId()) },
    });

    const viewer = await viewerOf(9971);
    const first = await viewer.next();
    expect(first).toMatchObject({
      _tag: "Live",
      line: expect.stringMatching(
        /^I am on site\.test and I am clicking ".+"\.$/u
      ),
      hasSendStarted: false,
    });
    expect(textInView(first)).toContain("3000");

    const unchanged = await viewer.next();
    expect(unchanged).toMatchObject({
      _tag: "Live",
      picture: { takenAtMillis: expect.any(Number) },
    });
    expect(unchanged).not.toHaveProperty("picture.jpegBase64");

    click.release();
    expect(await viewer.untilEnd()).toEqual({ _tag: "Ended", text: endedText });
    await waitForText("One flat fits.");
    expect(
      viewer.views.some((view) => textInView(view).includes("max-price=3000"))
    ).toBe(true);
  });

  it("says what the job does before the browser opens, and becomes live by itself", async () => {
    const start = fakeOwnerBrowser.holdNextStart();
    const click = fakeOwnerBrowser.holdNext("Click");
    await startFlatsJob(9972);
    await isHeldAt(start);
    const viewer = await viewerOf(9972);
    expect(await viewer.next()).toEqual({
      _tag: "NoBrowser",
      text: expect.stringContaining("Look at the flats"),
      hasSendStarted: false,
    });

    start.release();
    await isHeldAt(click);
    expect(await viewer.next()).toMatchObject({ _tag: "Live" });
    click.release();
    expect(await viewer.untilEnd()).toEqual({ _tag: "Ended", text: endedText });
  });

  it("stops the job as words do, one time", async () => {
    const click = fakeOwnerBrowser.holdNext("Click");
    const ownerId = await startFlatsJob(9973);
    await isHeldAt(click);
    const viewer = await viewerOf(9973);
    await viewer.next();

    expect(await viewer.stop()).toBe("I stopped this work.");
    expect(await jobStatusOf(ownerId)).toBe("stopped");
    expect(await viewer.stop()).toBe("This work already ended.");
    expect(await viewer.untilEnd()).toEqual({
      _tag: "Ended",
      text: stoppedText,
    });
    click.release();
    await waitFor(() => expect(fakeOwnerBrowser.running).toBe(0));
    expect(sentTexts()).not.toContain("One flat fits.");
  });

  it("shows the page that waits for the tap, and then the send", async () => {
    const { ownerId, card } = await startHeldForm(9974);
    const viewer = await viewerOf(9974);
    const waiting = await viewer.next();
    expect(waiting).toMatchObject({
      _tag: "Live",
      line: "I am on booking.test and I am waiting for your tap.",
      hasSendStarted: false,
    });

    const sending = fakeOwnerBrowser.holdNextSend("before_the_click");
    await tap(9974, card);
    await isHeldAt(sending);
    const sent = await viewer.next();
    expect(sent).toMatchObject({
      _tag: "Live",
      line: "I am on booking.test and I am sending the form.",
      hasSendStarted: true,
    });
    expect(textInView(sent)).toContain(ownerDetails.phone);

    sending.release();
    expect(await viewer.untilEnd()).toEqual({ _tag: "Ended", text: endedText });
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
  });

  it("lets the page that waits for the tap close at the same time as with no view", async () => {
    const alone = await heldMillisOf(9975, false);
    expect(Math.abs((await heldMillisOf(9969, true)) - alone)).toBeLessThan(
      1000
    );
  });

  it("says that Stop cannot take back a form on its way", async () => {
    const { ownerId, card } = await startHeldForm(9976);
    const viewer = await viewerOf(9976);
    const click = fakeOwnerBrowser.holdNextSend("after_the_click");
    await tap(9976, card);
    await isHeldAt(click);

    expect(await viewer.next()).toMatchObject({ hasSendStarted: true });
    expect(await viewer.stop()).toBe(
      "I stopped this work. The send of a form already started, and Stop cannot take it back."
    );
    expect(await jobStatusOf(ownerId)).toBe("stopped");
    click.release();
    await waitFor(() => expect(fakeOwnerBrowser.running).toBe(0));
    expect(receivedForms()).toHaveLength(1);
  });

  it("says that Stop cannot take back a form that the site confirmed, while the job goes on", async () => {
    const { ownerId, card } = await startHeldForm(9968);
    const viewer = await viewerOf(9968);
    const goOn = holdJobModel(fakeJobModel.doGenerateCalls.length);
    await tap(9968, card);
    await waitForText("confirmed it");

    expect(await viewer.next()).toMatchObject({ hasSendStarted: true });
    expect(await viewer.stop()).toBe(
      "I stopped this work. The send of a form already started, and Stop cannot take it back."
    );
    expect(await jobStatusOf(ownerId)).toBe("stopped");
    goOn();
    await waitForInstanceEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
  });

  it("withdraws the open card at a Stop in the view, so a later tap sends nothing", async () => {
    const { ownerId, card } = await startHeldForm(9977);
    const viewer = await viewerOf(9977);

    expect(await viewer.stop()).toBe("I stopped this work.");
    await tap(9977, card);
    await waitFor(() => expect(fakeOwnerBrowser.running).toBe(0));
    expect(receivedForms()).toEqual([]);
    expect(await jobStatusOf(ownerId)).toBe("stopped");
  });
});

const shellOf = async (jobId: string) => {
  const response = await sendToEdge(
    new Request(`https://agent.test${openLiveViewPath}?job=${jobId}`)
  );
  return await response.text();
};

describe("who can open the live view", { timeout: 60_000 }, () => {
  it("refuses each missing, old, changed, and foreign proof", async () => {
    const click = fakeOwnerBrowser.holdNext("Click");
    await startFlatsJob(9981);
    await isHeldAt(click);
    const jobId = shownJobId();
    const viewer = await viewerOf(9981);
    await viewer.next();
    const [scheme, pass = ""] = viewer.proof.split(" ");
    const { issuedAt = "", signature = "" } =
      /\.(?<issuedAt>\d+)\.(?<signature>[^.]+)$/u.exec(pass)?.groups ?? {};
    const otherJobId = crypto.randomUUID();
    const proofs = [
      undefined,
      "",
      "tma ",
      await oldLoginOf(9981),
      await loginChangedTo(9981),
      await loginOfOtherBot(9981),
      await loginOf(9_981_999),
      `${scheme} `,
      `${scheme} ${pass.slice(0, -1)}${pass.endsWith("0") ? "1" : "0"}`,
      `${scheme} 9982.${jobId}.${issuedAt}.${signature}`,
      `${scheme} 9981.${jobId}.${Number(issuedAt) + 60}.${signature}`,
      `${scheme} 9981.${otherJobId}.${issuedAt}.${signature}`,
    ];

    for (const path of [watchLiveViewPath, stopLiveViewPath]) {
      expect(
        // oxlint-disable-next-line no-await-in-loop
        await Promise.all(
          proofs.map((proof) => answerTo(path, proof, { jobId }))
        )
      ).toEqual(proofs.map(() => notAllowed));
      expect(
        // oxlint-disable-next-line no-await-in-loop
        await answerTo(path, viewer.proof, { jobId: otherJobId })
      ).toEqual(notAllowed);
    }
    click.release();
    await waitForText("One flat fits.");
  });

  it("takes a pass for ten minutes only", async () => {
    await startFlatsJob(9983);
    await waitForText("One flat fits.");
    const viewer = await viewerOf(9983);
    await viewer.next();
    const { proof, jobId } = viewer;

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 9 * 60_000 });
    expect(await answerTo(watchLiveViewPath, proof, { jobId })).toMatchObject({
      status: 200,
    });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 60_000 });
    expect(await answerTo(watchLiveViewPath, proof, { jobId })).toEqual(
      notAllowed
    );
  });

  it("gives another Owner the same answer for a job of somebody else and for no job", async () => {
    const click = fakeOwnerBrowser.holdNext("Click");
    const ownerId = await startFlatsJob(9984);
    await isHeldAt(click);
    await addOwner(9985);
    const other = await loginOf(9985);

    for (const path of [watchLiveViewPath, stopLiveViewPath]) {
      for (const jobId of [shownJobId(), crypto.randomUUID()]) {
        // oxlint-disable-next-line no-await-in-loop
        expect(await answerTo(path, other, { jobId })).toEqual(noSuchJob);
      }
    }
    expect(await jobStatusOf(ownerId)).toBe("running");

    const shell = await shellOf(shownJobId());
    expect(shell).toBe(await shellOf(crypto.randomUUID()));
    expect(shell).not.toContain(shownJobId());
    click.release();
    await waitForText("One flat fits.");
  });

  it("gives a suspended Owner nothing, also with the pass of an open view", async () => {
    const click = fakeOwnerBrowser.holdNext("Click");
    const ownerId = await startFlatsJob(9986);
    await isHeldAt(click);
    const viewer = await viewerOf(9986);
    expect(await viewer.next()).toMatchObject({ _tag: "Live" });
    await suspend(ownerId);

    const { jobId } = viewer;
    for (const proof of [viewer.proof, await loginOf(9986)]) {
      for (const path of [watchLiveViewPath, stopLiveViewPath]) {
        // oxlint-disable-next-line no-await-in-loop
        expect(await answerTo(path, proof, { jobId })).toEqual(notAllowed);
      }
    }
    click.release();
    await waitForJobEnd(ownerId);
  });

  it("gives no picture to an Owner who is suspended while the view waits for one", async () => {
    const click = fakeOwnerBrowser.holdNext("Click");
    const ownerId = await startFlatsJob(9970);
    await isHeldAt(click);
    const viewer = await viewerOf(9970);
    const seen = await viewer.next();
    const waiting = answerTo(watchLiveViewPath, viewer.proof, {
      jobId: viewer.jobId,
      seenPictureId: seen._tag === "Live" ? seen.picture?.pictureId : "",
    });
    await scheduler.wait(300);
    await suspend(ownerId);

    expect(await waiting).toEqual(notAllowed);
    click.release();
    await waitForJobEnd(ownerId);
  });

  it("takes nothing from the phone but the wait for a picture and Stop", async () => {
    const click = fakeOwnerBrowser.holdNext("Click");
    const ownerId = await startFlatsJob(9987);
    await isHeldAt(click);
    const viewer = await viewerOf(9987);
    await viewer.next();
    const { proof, jobId } = viewer;

    const extras = [
      { step: { _tag: "Click", element: 1 } },
      { stop: true },
      { text: "typed by the phone" },
      { url: "https://other.test/" },
    ];
    for (const body of [
      {},
      { jobId: "nope" },
      { jobId, seenPictureId: 7 },
      [],
      ...extras.map((extra) => ({ jobId, ...extra })),
    ]) {
      for (const path of [watchLiveViewPath, stopLiveViewPath]) {
        if (path === stopLiveViewPath && "seenPictureId" in body) {
          continue;
        }
        // oxlint-disable-next-line no-await-in-loop
        expect(await answerTo(path, proof, body)).toEqual({
          status: 400,
          body: { refusal: "invalid_request" },
        });
      }
    }
    for (const path of [
      "/live/click",
      "/live/type",
      `${watchLiveViewPath}/x`,
    ]) {
      // oxlint-disable-next-line no-await-in-loop
      const { status } = await askLiveView(path, proof, { jobId });
      expect(status).toBe(404);
    }
    expect(await jobStatusOf(ownerId)).toBe("running");
    click.release();
    await waitForText("One flat fits.");
  });
});

const promptsOfJob = () =>
  fakeJobModel.doGenerateCalls.map(({ prompt }) =>
    JSON.stringify(prompt)
      .replaceAll(/\d{1,2}:\d{2}/gu, "TIME")
      .replaceAll(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gu, "ID")
      .replaceAll(/Approval, id [\w-]{12}/gu, "Approval, id ID")
  );

const siteRequests = () =>
  fakeOwnerBrowser.bookingSite.record.requests.map(
    ({ host, method, values }) => ({ host, method, values })
  );

type Watching = (
  telegramUserId: number,
  isOver: () => boolean
) => Promise<void>;

const noView: Watching = () => Promise.resolve();

const openView: Watching = async (telegramUserId) => {
  await waitFor(() => expect(shownJobId()).not.toBe(""));
  const viewer = await viewerOf(telegramUserId);
  await viewer.untilEnd();
};

const dropInterval = 100;

const viewThatDrops: Watching = async (telegramUserId, isOver) => {
  await waitFor(() => expect(shownJobId()).not.toBe(""));
  const login = await loginOf(telegramUserId);
  const jobId = shownJobId();
  const dropped: Promise<unknown>[] = [];
  while (!isOver()) {
    dropped.push(new Viewer(login, jobId).next());
    // oxlint-disable-next-line no-await-in-loop
    await scheduler.wait(dropInterval);
  }
  await Promise.all(dropped);
};

const runWith = async (
  watching: Watching,
  telegramUserId: number,
  work: () => Promise<string>
) => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
  let isOver = false;
  const [ownerId] = await Promise.all([
    work().finally(() => {
      isOver = true;
    }),
    watching(telegramUserId, () => isOver),
  ]);
  return {
    prompts: promptsOfJob(),
    requests: siteRequests(),
    texts: sentTexts(),
    starts: fakeOwnerBrowser.starts,
    mostRunning: fakeOwnerBrowser.mostRunning,
    status: await jobStatusOf(ownerId),
  };
};

const lookUpOf = (telegramUserId: number) => async () => {
  const ownerId = await startFlatsJob(telegramUserId);
  await waitForText("One flat fits.");
  await waitForJobEnd(ownerId);
  return ownerId;
};

const sendOf = (telegramUserId: number) => async () => {
  const { ownerId, card } = await startHeldForm(telegramUserId);
  await tap(telegramUserId, card);
  await waitForText("confirmed it");
  await waitForJobEnd(ownerId);
  expect(receivedForms()).toHaveLength(1);
  return ownerId;
};

describe("The work with a live view and without", { timeout: 90_000 }, () => {
  it("has the same steps and the same result in a look-up", async () => {
    const alone = await runWith(noView, 9988, lookUpOf(9988));

    expect(await runWith(openView, 9989, lookUpOf(9989))).toEqual(alone);
    expect(await runWith(viewThatDrops, 9990, lookUpOf(9990))).toEqual(alone);
    expect(alone.status).toBe("done");
  });

  it("has the same steps, the same requests to the site, and one form in a send", async () => {
    const alone = await runWith(noView, 9991, sendOf(9991));

    expect(await runWith(openView, 9992, sendOf(9992))).toEqual(alone);
    expect(await runWith(viewThatDrops, 9993, sendOf(9993))).toEqual(alone);
  });
});

const filesThatHold = async (text: string) => {
  const { objects } = await env.FILES.list();
  const contents = await Promise.all(
    objects.map(async ({ key }) => {
      const file = await env.FILES.get(key);
      return (await file?.text()) ?? "";
    })
  );
  return contents.filter((content) => content.includes(text)).length;
};

const placesThatHold = async (ownerId: string, text: string) => {
  const countIn = (texts: readonly string[]) =>
    texts.filter((place) => place.includes(text)).length;
  return {
    stores: countIn(await everyStoreText(ownerId)),
    logs: countIn(logged),
    modelRequests: countIn(
      [...fakeModel.doGenerateCalls, ...fakeJobModel.doGenerateCalls].map(
        (call) => JSON.stringify(call)
      )
    ),
    messages: countIn(sentTexts()),
    files: await filesThatHold(text),
  };
};

const nowhere = {
  stores: 0,
  logs: 0,
  modelRequests: 0,
  messages: 0,
  files: 0,
};

const sentPicturesOf = ({ views }: Viewer) =>
  views.flatMap((view) =>
    view._tag === "Live" && view.picture?.jpegBase64 !== undefined
      ? [view.picture.jpegBase64]
      : []
  );

const formWithCode = async (telegramUserId: number, isWatched: boolean) => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
  logged.length = 0;
  const { ownerId, card } = await startHeldForm(telegramUserId);
  const viewer = await viewerOf(telegramUserId);
  const seesInView = async (text: string) => {
    if (isWatched) {
      expect(textInView(await viewer.next())).toContain(text);
    }
  };
  turnOn("sms_code");
  const send = fakeOwnerBrowser.holdNextSend("before_the_click");
  await tap(telegramUserId, card);
  await isHeldAt(send);
  await seesInView(ownerDetails.phone ?? "");
  send.release();
  await waitForText("sent you a code");
  const codeSend = fakeOwnerBrowser.holdNextSend("before_the_click");
  await write(telegramUserId, smsCode);
  await isHeldAt(codeSend);
  await seesInView(smsCode);
  codeSend.release();
  await waitForText("took the code");
  await waitForJobEnd(ownerId);
  if (isWatched) {
    await viewer.untilEnd();
  }
  return {
    phone: await placesThatHold(ownerId, ownerDetails.phone ?? ""),
    code: await placesThatHold(ownerId, smsCode),
    pictures: await Promise.all(
      sentPicturesOf(viewer).map((picture) => placesThatHold(ownerId, picture))
    ),
  };
};

describe("What the live view shows", { timeout: 90_000 }, () => {
  it("goes to no model, File, Trace, Journal Entry, or log", async () => {
    const unwatched = await formWithCode(9994, false);
    const watched = await formWithCode(9995, true);

    expect(watched.code).toEqual(unwatched.code);
    expect(watched.phone).toEqual(unwatched.phone);
    expect(watched.code).toEqual(nowhere);
    expect(watched.pictures.length).toBeGreaterThan(1);
    for (const places of watched.pictures) {
      expect(places).toEqual(nowhere);
    }
    expect(watched.phone).toMatchObject({
      logs: 0,
      modelRequests: 0,
      files: 0,
    });
  });
});
