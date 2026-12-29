import { clientFrameText } from "@repo/contracts/device-socket";
import { env, introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { testSitePath } from "../browser-trial/test-site/test-site.ts";
import { backgroundJobsToolName } from "../src/background-job/background-jobs-tool-names.ts";
import { picturesBeforeFailureText } from "../src/background-job/job-end.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { sendPicturesToolName } from "../src/background-job/send-pictures-tool-name.ts";
import {
  noBrowserNotice,
  noJobNotice,
  screenFollowsNotice,
} from "../src/background-job/show-current-screen-tool.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  endedJobPressNotice,
  noScreenPressNotice,
  shownScreenPressNotice,
} from "../src/personal-agent/job-press.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { deviceClient, newClientMessageId } from "./device-client.ts";
import { fakeApp } from "./fake-app-channel.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import {
  fakeModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const flatsUrl = `https://site.test${testSitePath}/flats`;
const filteredUrl = `${flatsUrl}?max-price=3000&rooms=Any+number`;
const startReply = "I am on it.";
const flat = "Flat by the park: 2 rooms, 2800 zł";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  statement: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(statement).toArray()
  );

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const captions = () => fakeTelegram.photos.map(({ caption }) => caption);

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const move = (callTool: string, input: object = {}): ScriptedJobStep => ({
  callTool,
  input,
});

const browse = (pictures?: "asked" | "follow") =>
  move(runBrowserTaskToolName, {
    goal: "Find it on the site",
    startUrl: flatsUrl,
    locale: "en-GB",
    ...(pictures === undefined ? {} : { pictures }),
  });

const filterMoves = [
  move("type_text", { element: 1, text: "3000", show: "All flats" }),
  move("click", { element: 3, show: "The price is set" }),
];

const foundWithPicture = move("finish", {
  result: "found",
  quotes: [flat],
  answer: "The flat by the park has 2 rooms and costs 2800 zł.",
  show: "The flats under 3000 zł",
});

const threePictures = [browse(), ...filterMoves, foundWithPicture];

const onlyPicture = move("finish", {
  result: "found",
  quotes: [],
  show: "The page with the flats",
});

const finishJob = (result: unknown, more: object = {}) =>
  move(finishJobToolName, { result, ...more });

const pause = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  return {
    waits: { waitsFor: promise } satisfies ScriptedJobStep,
    opens: () => resolve(undefined),
  };
};

const says = async (
  userId: number,
  text: string,
  steps: Parameters<typeof scriptModel>[0]
) => {
  scriptModel(steps);
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
};

const startJob = async (
  userId: number,
  steps: readonly ScriptedJobStep[],
  text = "Look at the site for me"
) => {
  scriptJobModel(steps);
  await says(userId, text, [
    { callTool: startBackgroundJobToolName, input: {} },
    { say: startReply },
  ]);
  await waitFor(() => expect(sentTexts()).toContain(startReply));
};

const jobOf = async (ownerId: string) => {
  const [job] = await rowsOf<{ job_id: string; status: string }>(
    ownerId,
    "SELECT job_id, status FROM background_jobs"
  );
  return job ?? { job_id: "", status: "none" };
};

const isHeldAt = async ({
  arrived,
}: ReturnType<typeof fakeOwnerBrowser.holdNext>) => {
  let isHeld = false;
  const markHeld = async () => {
    await arrived;
    isHeld = true;
  };
  await Promise.all([markHeld(), waitFor(() => expect(isHeld).toBe(true))]);
};

const statusOf = async (ownerId: string) => {
  const { status } = await jobOf(ownerId);
  return status;
};

const pressesShowMe = async (userId: number, ownerId: string) => {
  const { job_id: jobId } = await jobOf(ownerId);
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data: `undo:b${jobId}`,
      messageId: fakeTelegramMessageIdAt(sentTexts().indexOf(startReply)),
    })
  );
};

const pressAnswers = () => fakeTelegram.pressAnswers.map(({ text }) => text);

const lastChatPrompt = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

const promptsOfBrowser = () =>
  fakeJobModel.doGenerateCalls
    .filter(({ tools }) =>
      (tools ?? []).some(({ name }) => name === "open_page")
    )
    .map(({ prompt }) =>
      JSON.stringify(prompt).replaceAll(/\d{1,2}:\d{2}/gu, "TIME")
    );

const objectsOf = async (ownerId: string) => {
  const { objects } = await env.FILES.list();
  return objects.filter(({ key }) => key.includes(ownerId));
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
});

afterEach(() => {
  resetJobModel();
  fakeOwnerBrowser.reset();
});

describe("The pictures of a job", { timeout: 60_000 }, () => {
  it("mix texts, pictures of one site with comments, and an album in the order of Billy", async () => {
    await addOwner(9801);
    await startJob(9801, [
      ...threePictures,
      finishJob([
        { text: "One flat fits." },
        { picture: 3, comment: "The one by the park" },
        { text: "This is how I got there:" },
        { album: [{ picture: 1 }, { picture: 2 }] },
      ]),
    ]);

    await waitFor(() => expect(fakeTelegram.albums).toHaveLength(1));
    expect(sentTexts()).toEqual([
      startReply,
      "One flat fits.",
      "This is how I got there:",
    ]);
    expect(captions()).toEqual([
      `The one by the park\n${filteredUrl}`,
      `All flats\n${flatsUrl}`,
      `The price is set\n${flatsUrl}`,
    ]);
    expect(fakeTelegram.albums[0]).toHaveLength(2);
  });

  it("come after the text, one by one, when Billy places none", async () => {
    await addOwner(9802);
    await startJob(9802, [...threePictures, finishJob("One flat fits.")]);

    await waitFor(() => expect(captions()).toHaveLength(3));
    expect(captions()).toEqual([
      `All flats\n${flatsUrl}`,
      `The price is set\n${flatsUrl}`,
      `The flats under 3000 zł\n${filteredUrl}`,
    ]);
    expect(fakeTelegram.albums).toEqual([]);
  });

  it("stop when the message is deleted while its first item is sent", async () => {
    const ownerId = await addOwner(9830);
    const { waits, opens } = pause();
    await startJob(9830, [
      ...threePictures,
      waits,
      finishJob("One flat fits."),
    ]);
    const releaseSends = fakeTelegram.holdSends();
    opens();
    await waitFor(() => expect(sentTexts()).toContain("One flat fits."));

    await rowsOf(ownerId, "DELETE FROM background_job_messages");
    releaseSends();

    await waitFor(async () =>
      expect(
        JSON.stringify(
          await rowsOf(ownerId, "SELECT * FROM conversation_messages")
        )
      ).toContain("[Background Job, ")
    );
    await scheduler.wait(200);
    expect(captions()).toEqual([]);
  });

  it("stay out when Billy leaves them out", async () => {
    const ownerId = await addOwner(9803);
    await startJob(9803, [
      ...threePictures,
      finishJob("One flat fits.", { leaveOutPictures: true }),
    ]);

    await waitFor(() => expect(sentTexts()).toContain("One flat fits."));
    await waitFor(async () =>
      expect(
        await rowsOf(ownerId, "SELECT message_id FROM background_job_messages")
      ).toEqual([])
    );
    expect(captions()).toEqual([]);
  });

  it("can be the whole answer, with no quotes and no text", async () => {
    await addOwner(9804);
    await startJob(9804, [
      browse("asked"),
      onlyPicture,
      finishJob([{ picture: 1 }]),
    ]);

    await waitFor(() =>
      expect(captions()).toEqual([`The page with the flats\n${flatsUrl}`])
    );
    expect(sentTexts()).toEqual([startReply]);
  });

  it("as the whole answer come before a sentence for the change that the job made", async () => {
    await addOwner(9871);
    await startJob(9871, [
      move(notesToolName, { op: "add", text: "Ask about the balcony" }),
      browse("asked"),
      onlyPicture,
      finishJob([{ picture: 1 }]),
    ]);

    await waitFor(() =>
      expect(sentTexts()).toEqual([
        startReply,
        'I saved the note "Ask about the balcony".',
      ])
    );
    expect(captions()).toHaveLength(1);
  });

  it("show two pages as the whole answer, and never the same view twice", async () => {
    await addOwner(9817);
    const calendar = `https://site.test${testSitePath}/calendar`;
    const showDay = (element: number, show: string) =>
      move("click", { element, show });
    await startJob(9817, [
      move(runBrowserTaskToolName, {
        goal: "Show Monday and Tuesday",
        startUrl: calendar,
        locale: "en-GB",
        pictures: "asked",
      }),
      showDay(2, "Monday"),
      showDay(1, "Tuesday"),
      showDay(2, "Monday again"),
      move("finish", {
        result: "found",
        quotes: ["14:15"],
        answer: "Monday 10:00, Tuesday 14:15",
      }),
      move("finish", {
        result: "found",
        quotes: [],
        answer: "Monday 10:00, Tuesday 14:15",
      }),
      finishJob("Here are both days."),
    ]);

    await waitFor(() => expect(captions()).toHaveLength(2));
    expect(captions()).toEqual([
      `Monday\n${calendar}`,
      `Tuesday\n${calendar}?day=Tuesday`,
    ]);
    const lastPrompt = promptsOfBrowser().at(-1);
    expect(lastPrompt).toContain(
      "Pages that the person already has as pictures:"
    );
    expect(lastPrompt).toContain("those pictures are the answer");
    expect(
      JSON.stringify(fakeJobModel.doGenerateCalls.at(-1)?.prompt)
    ).not.toContain("Monday 10:00, Tuesday 14:15");
    expect(sentTexts().at(-1)).toBe("Here are both days.");
  });

  it("take only the numbers of this job, each one time", async () => {
    await addOwner(9805);
    await startJob(9805, [
      browse("asked"),
      onlyPicture,
      finishJob([{ picture: 7 }]),
      finishJob([{ picture: 1 }, { picture: 1 }]),
      finishJob([{ picture: 1 }]),
    ]);

    await waitFor(() => expect(captions()).toHaveLength(1));
    const refusals = JSON.stringify(
      fakeJobModel.doGenerateCalls.at(-1)?.prompt
    );
    expect(refusals).toContain("has no picture with the number 7");
    expect(refusals).toContain("Place each picture only one time");
  });

  it("can be sent during the job, and do not come again with the result", async () => {
    const ownerId = await addOwner(9806);
    const { waits, opens } = pause();
    await startJob(9806, [
      browse("asked"),
      onlyPicture,
      move(sendPicturesToolName, { pictures: [{ picture: 1 }] }),
      waits,
      finishJob("That is all."),
    ]);

    await waitFor(() => expect(captions()).toHaveLength(1));
    expect(await statusOf(ownerId)).toBe("running");
    opens();
    await waitFor(() => expect(sentTexts()).toContain("That is all."));
    await waitFor(async () =>
      expect(
        await rowsOf(ownerId, "SELECT message_id FROM background_job_messages")
      ).toEqual([])
    );
    expect(captions()).toHaveLength(1);
  });

  it("come at once while the browser works when the Owner wants to follow", async () => {
    await addOwner(9807);
    const click = fakeOwnerBrowser.holdNext("Click");
    await startJob(9807, [
      browse("follow"),
      ...filterMoves,
      foundWithPicture,
      finishJob("One flat fits."),
    ]);
    await isHeldAt(click);

    await waitFor(() =>
      expect(captions()).toEqual([
        `All flats\n${flatsUrl}`,
        `The price is set\n${flatsUrl}`,
      ])
    );
    click.release();
    await waitFor(() => expect(captions()).toHaveLength(3));
  });

  it("reach the Owner when the job fails after them", async () => {
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    await addOwner(9808);
    await startJob(9808, [
      ...threePictures,
      ...Array.from({ length: 6 }, () => ({ say: "I call no tool." })),
    ]);

    await waitFor(() => expect(captions()).toHaveLength(3));
    expect(sentTexts().at(-1)).toContain(picturesBeforeFailureText);
  });

  it("give the Owner their comments and links as text when Telegram refuses an album", async () => {
    await addOwner(9810);
    fakeTelegram.refusePhotos();
    await startJob(9810, [
      ...threePictures,
      finishJob([{ album: [{ picture: 1 }, { picture: 3 }] }]),
    ]);

    await waitFor(() =>
      expect(sentTexts()).toContain(
        `All flats\n${flatsUrl}\n\nThe flats under 3000 zł\n${filteredUrl}`
      )
    );
  });

  it("give the Owner the other pictures when one of an album cannot be read", async () => {
    const ownerId = await addOwner(9831);
    const { waits, opens } = pause();
    await startJob(9831, [
      ...threePictures,
      waits,
      finishJob([{ album: [{ picture: 1 }, { picture: 2 }, { picture: 3 }] }]),
    ]);
    const kept = await waitFor(async () => {
      const rows = await rowsOf<{ file_id: string }>(
        ownerId,
        "SELECT file_id FROM background_job_pictures ORDER BY picture_number"
      );
      expect(rows).toHaveLength(3);
      return rows;
    });
    const objects = await objectsOf(ownerId);
    const second = objects.find(({ key }) =>
      key.includes(kept[1]?.file_id ?? "none")
    );
    await env.FILES.delete(second?.key ?? "");
    opens();

    await waitFor(() =>
      expect(sentTexts()).toContain(`The price is set\n${flatsUrl}`)
    );
    expect(captions()).toEqual([
      `All flats\n${flatsUrl}`,
      `The flats under 3000 zł\n${filteredUrl}`,
    ]);
  });

  it("come in the app in the order of Billy, each with its comment and link", async () => {
    fakeApp.useMobileChannel();
    const ownerId = await addOwner(9809);
    const app = await deviceClient(ownerId);
    await startJob(9809, [
      ...threePictures,
      finishJob([
        { picture: 3 },
        { text: "This is how I got there:" },
        { album: [{ picture: 1 }, { picture: 2 }] },
      ]),
    ]);
    await waitFor(() => expect(fakeTelegram.albums).toHaveLength(1));

    const { items } = await app.read({ _tag: "ReadNewest" });
    const shown = items.flatMap((item) => {
      if (item._tag === "BillyDocument") {
        return [item.caption];
      }
      return item._tag === "BillyText" ? [item.text] : [];
    });
    const inOrder = shown.at(-1) === startReply ? shown.toReversed() : shown;
    expect(inOrder).toEqual([
      startReply,
      `The flats under 3000 zł\n${filteredUrl}`,
      "This is how I got there:",
      `All flats\n${flatsUrl}`,
      `The price is set\n${flatsUrl}`,
    ]);
    app.socket.close();
  });
});

describe("The current screen", { timeout: 60_000 }, () => {
  const heldFilterJob = [
    browse(),
    move("type_text", { element: 1, text: "3000" }),
    move("click", { element: 3 }),
    move("finish", { result: "found", quotes: [flat], answer: "2800 zł." }),
    finishJob("One flat fits."),
  ];

  const screenCaption = /^I am on site\.test and I am clicking ".+"\.\nhttps:/u;

  it("comes with a tap on Show me, and the next steps of the task see the same as with no tap", async () => {
    await addOwner(9811);
    await startJob(9811, heldFilterJob);
    await waitFor(() => expect(sentTexts()).toContain("One flat fits."));
    await waitFor(() => expect(captions()).toHaveLength(1));
    const undisturbed = promptsOfBrowser();
    resetFakes();
    resetJobModel();

    const ownerId = await addOwner(9812);
    const click = fakeOwnerBrowser.holdNext("Click");
    await startJob(9812, heldFilterJob);
    await isHeldAt(click);
    await pressesShowMe(9812, ownerId);
    await waitFor(() =>
      expect(captions()).toEqual([expect.stringMatching(screenCaption)])
    );
    expect(pressAnswers()).toContain(shownScreenPressNotice);
    expect(await statusOf(ownerId)).toBe("running");
    click.release();

    await waitFor(() => expect(sentTexts()).toContain("One flat fits."));
    expect(promptsOfBrowser()).toEqual(undisturbed);
  });

  it("comes after the reply when the Owner asks in words", async () => {
    const ownerId = await addOwner(9813);
    const click = fakeOwnerBrowser.holdNext("Click");
    await startJob(9813, heldFilterJob);
    await isHeldAt(click);

    await says(9813, "Show me what you see now", [
      { callTool: backgroundJobsToolName, input: { op: "show_screen" } },
      { say: "Here is my screen." },
    ]);

    await waitFor(() =>
      expect(captions()).toEqual([expect.stringMatching(screenCaption)])
    );
    expect(sentTexts()).toContain("Here is my screen.");
    expect(lastChatPrompt()).toContain(screenFollowsNotice);
    expect(await statusOf(ownerId)).toBe("running");
    click.release();
    await waitFor(() => expect(sentTexts()).toContain("One flat fits."));
  });

  it("leaves no stored picture when the reply was not sent", async () => {
    const ownerId = await addOwner(9833);
    const click = fakeOwnerBrowser.holdNext("Click");
    await startJob(9833, heldFilterJob);
    await isHeldAt(click);
    fakeTelegram.answerWith("refuse");
    await says(9833, "Show me what you see now", [
      { callTool: backgroundJobsToolName, input: { op: "show_screen" } },
      { say: "Here is my screen." },
    ]);
    await waitFor(async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM journal_entries WHERE kind = 'ReplyFailed'"
        )
      ).not.toEqual([])
    );

    await waitFor(async () => expect(await objectsOf(ownerId)).toEqual([]));
    expect(captions()).toEqual([]);
    fakeTelegram.answerWith("confirm");
    click.release();
    await waitFor(() => expect(sentTexts()).toContain("One flat fits."));
  });

  it("is no earlier picture when the page closed before the reply was sent", async () => {
    const ownerId = await addOwner(9832);
    const click = fakeOwnerBrowser.holdNext("Click");
    await startJob(9832, heldFilterJob);
    await isHeldAt(click);
    const releaseSends = fakeTelegram.holdSends();
    await says(9832, "Show me what you see now", [
      { callTool: backgroundJobsToolName, input: { op: "show_screen" } },
      { say: "Here is my screen." },
    ]);
    await waitFor(() => expect(sentTexts()).toContain("Here is my screen."));

    click.release();
    await waitFor(async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM journal_entries WHERE kind = 'BrowserTaskRan'"
        )
      ).toHaveLength(1)
    );
    releaseSends();

    await waitFor(() =>
      expect(sentTexts()).toContainEqual(
        expect.stringContaining("I have no page open in a browser now")
      )
    );
    expect(captions()).not.toContainEqual(expect.stringMatching(screenCaption));
  });

  it("is a word about the job and no earlier picture when no browser is open", async () => {
    const ownerId = await addOwner(9814);
    const { waits, opens } = pause();
    await startJob(9814, [
      browse("asked"),
      onlyPicture,
      waits,
      finishJob("Done.", { leaveOutPictures: true }),
    ]);
    await waitFor(async () =>
      expect(
        await rowsOf(ownerId, "SELECT file_id FROM background_job_pictures")
      ).toHaveLength(1)
    );

    await pressesShowMe(9814, ownerId);
    await waitFor(() => expect(pressAnswers()).toContain(noScreenPressNotice));
    expect(sentTexts().at(-1)).toContain("Look at the site for me");
    await says(9814, "Show me the screen", [
      { callTool: backgroundJobsToolName, input: { op: "show_screen" } },
      { say: "No page is open now." },
    ]);
    await waitFor(() => expect(sentTexts()).toContain("No page is open now."));
    expect(lastChatPrompt()).toContain(noBrowserNotice);

    opens();
    await waitFor(() => expect(sentTexts()).toContain("Done."));
    expect(captions()).toEqual([]);
    await pressesShowMe(9814, ownerId);
    await waitFor(() => expect(pressAnswers()).toContain(endedJobPressNotice));
    await says(9814, "Show me the screen again", [
      { callTool: backgroundJobsToolName, input: { op: "show_screen" } },
      { say: "Nothing runs now." },
    ]);
    await waitFor(() => expect(sentTexts()).toContain("Nothing runs now."));
    expect(lastChatPrompt()).toContain(noJobNotice);
    expect(captions()).toEqual([]);
  });

  it("comes in the app with a tap on Show me there", async () => {
    fakeApp.useMobileChannel();
    const ownerId = await addOwner(9815);
    const app = await deviceClient(ownerId);
    const click = fakeOwnerBrowser.holdNext("Click");
    await startJob(9815, heldFilterJob);
    await isHeldAt(click);
    const page = await app.read({ _tag: "ReadNewest" });
    const start = page.items.find(
      (item) => item._tag === "BillyText" && item.text === startReply
    );
    const buttons =
      start?._tag === "BillyText" ? (start.undoButtons ?? []) : [];
    expect(buttons.map(({ label }) => label)).toEqual(["Show me"]);

    const pressId = newClientMessageId();
    app.socket.send(
      clientFrameText({
        _tag: "PressUndo",
        pressId,
        itemId: start?.itemId ?? "",
        receiptItemId: buttons[0]?.receiptItemId ?? "",
      })
    );

    expect(await app.pressAnswerOf(pressId)).toMatchObject({
      notice: shownScreenPressNotice,
    });
    const after = await app.read({ _tag: "ReadNewest" });
    expect(after.items).toContainEqual(
      expect.objectContaining({
        _tag: "BillyDocument",
        channel: "app",
        caption: expect.stringMatching(screenCaption),
      })
    );
    click.release();
    await waitFor(() => expect(sentTexts()).toContain("One flat fits."));
    app.socket.close();
  });

  it("leaves no picture in the storage after a Forget", async () => {
    const ownerId = await addOwner(9816);
    const click = fakeOwnerBrowser.holdNext("Click");
    await startJob(9816, [
      browse(),
      ...filterMoves,
      foundWithPicture,
      finishJob("One flat fits."),
    ]);
    await isHeldAt(click);
    await pressesShowMe(9816, ownerId);
    await waitFor(() => expect(captions()).toHaveLength(1));
    expect(await objectsOf(ownerId)).toHaveLength(3);

    const agent = await agentOf(ownerId);
    using port = await agent.backgroundJobs();
    await port.forgetEveryJob();
    click.release();

    await waitFor(() => expect(fakeOwnerBrowser.running).toBe(0));
    expect(await objectsOf(ownerId)).toEqual([]);
    expect(await rowsOf(ownerId, "SELECT file_id FROM files")).toEqual([]);
    expect(
      await rowsOf(ownerId, "SELECT file_id FROM background_job_pictures")
    ).toEqual([]);
  });
});
