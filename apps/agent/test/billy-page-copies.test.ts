import {
  lastPageValuesPath,
  pageCopyForms,
  sharePagePath,
} from "@repo/contracts/billy-page";
import type {
  LastPageValues,
  SharePageAnswer,
} from "@repo/contracts/billy-page";
import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { copyFailedText, noTableText } from "../src/billy-page/copy-page.ts";
import { pageCopyNotSentText } from "../src/billy-page/send-page-copies.ts";
import {
  copyNotSentText,
  newerValuesText,
} from "../src/billy-page/share-page.ts";
import { filesToolName } from "../src/file/file-tool-names.ts";
import {
  copiesOf,
  objectKeysOf,
  textOfCopy,
} from "./billy-page-copies-flow.ts";
import {
  callPages,
  cardsShown,
  currentSourceOf,
  distanceSource,
  lastValuesOf,
  logRun,
  makePageCard,
  notesSource,
  noteTexts,
  openPage,
  ownerWithRuns,
  pageInput,
  pageName,
  shareInTelegram,
  shareRequestOf,
} from "./billy-page-flow.ts";
import { pageOfJob, picturePageSteps } from "./billy-page-research-flow.ts";
import { newAddress, newCode, pair } from "./device-requests.ts";
import { resetJobModel, scriptJobModel } from "./fake-job-model.ts";
import { fakePagePictures } from "./fake-page-pictures.ts";
import {
  fakeFilePuts,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  keepNote,
  noteIdOf,
} from "./forget-test-agent.ts";
import { finishJob, handsOver, jobsOf, waitFor } from "./job-start-flow.ts";
import { say, toolOutputOf } from "./mcp-approval-flow.ts";
import { countOf } from "./routine-flow.ts";
import { sendToEdge } from "./telegram-requests.ts";
import { sentTexts } from "./trigger-flow.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";

const multiTurnTimeout = { timeout: 30_000 };

const ownerWithPage = async (userId: number) => {
  const owner = await ownerWithRuns(userId);
  await logRun(userId, owner.runId, "8 km");
  const pageId = await makePageCard(
    userId,
    pageInput([distanceSource(owner.runId)])
  );
  return { ...owner, pageId };
};

const shownAfterOpen = async (userId: number, pageId: string) => {
  await currentSourceOf(userId, { pageId, version: 1, source: "runs" });
  return lastValuesOf(userId, pageId);
};

const appOf = async (ownerId: string) => {
  const device = await pair(await newCode(ownerId));
  return async <Answer>(path: string, body: object) => {
    const response = await sendToEdge(
      new Request(`https://agent.test${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": newAddress(),
          Authorization: deviceAuthorizationOf(device),
        },
        body: JSON.stringify(body),
      })
    );
    return response.json<Answer>();
  };
};

const documentsShown = (count: number) =>
  vi.waitFor(
    () => {
      expect(fakeTelegram.documents).toHaveLength(count);
      return fakeTelegram.documents;
    },
    { timeout: 10_000 }
  );

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(resetJobModel);

describe("Share on a page", multiTurnTimeout, () => {
  it("sends a PDF, a picture, and a CSV with the shown values and times into the Telegram chat, and they stay the same", async () => {
    const { userId, ownerId, runId, pageId } = await ownerWithPage(1_170_001);
    await logRun(userId, runId, "5 km");
    const shown = await shownAfterOpen(userId, pageId);
    const { readAt } = shown.drawing.sources["runs"] ?? { readAt: "none" };

    for (const form of pageCopyForms) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await shareInTelegram(userId, shown, form)).toEqual({
        _tag: "SentToChat",
      });
    }

    const day = readAt.slice(0, 7);
    expect(fakeTelegram.documents.map(({ filename }) => filename)).toEqual(
      ["pdf", "png", "csv"].map((extension) =>
        expect.stringMatching(
          new RegExp(`^${pageName} ${day}-\\d\\d\\.${extension}$`, "u")
        )
      )
    );
    const copies = await copiesOf(ownerId);
    expect(copies).toMatchObject(
      [
        { kind: "pdf", media_type: "application/pdf" },
        { kind: "photo", media_type: "image/png" },
        { kind: "text", media_type: "text/csv" },
      ].map((copy) => ({
        ...copy,
        origin: "billy_page",
        trust_level: "owner",
        page_id: pageId,
        purpose: "copy",
      }))
    );
    const textsOfCopies = () =>
      Promise.all(copies.map(({ file_id }) => textOfCopy(ownerId, file_id)));
    const texts = await textsOfCopies();
    for (const text of texts.slice(0, 2)) {
      expect(text).toContain('"value":13');
      expect(text).toContain(readAt);
    }
    expect(texts[2]).toContain('""value"":13');
    expect(texts[2]).toMatch(
      new RegExp(`All runs,${day}-\\d\\d \\d\\d:${readAt.slice(14, 16)},`, "u")
    );

    await logRun(userId, runId, "7 km");
    const later = await shownAfterOpen(userId, pageId);
    expect(later.drawing.sources["runs"]?.data).toMatchObject({
      result: { value: 20 },
    });
    expect(await textsOfCopies()).toEqual(texts);
  });

  it("says in each copy why a source is not current, as the page does", async () => {
    const { userId, ownerId, pageId } = await ownerWithPage(1_170_008);
    const problem = "I could not read the current value.";
    const last = await lastValuesOf(userId, pageId);
    const sources = Object.fromEntries(
      Object.entries(last.drawing.sources).map(([name, source]) => [
        name,
        { ...source, problem },
      ])
    );
    const shown = { ...last, drawing: { ...last.drawing, sources } };

    await shareInTelegram(userId, shown, "pdf");
    await shareInTelegram(userId, shown, "csv");

    const copies = await copiesOf(ownerId);
    const texts = await Promise.all(
      copies.map(({ file_id }) => textOfCopy(ownerId, file_id))
    );
    expect(texts).toHaveLength(2);
    for (const text of texts) {
      expect(text).toContain(problem);
    }
  });

  it("gives the copy to the app for the share sheet, and nothing to the Telegram chat", async () => {
    const { ownerId, pageId } = await ownerWithPage(1_170_002);
    const ask = await appOf(ownerId);
    const shown = await ask<LastPageValues>(lastPageValuesPath, { pageId });

    const answer = await ask<SharePageAnswer>(
      sharePagePath,
      shareRequestOf(shown, "csv")
    );

    expect(answer).toMatchObject({
      _tag: "Copied",
      filename: expect.stringMatching(/^Marathon \d{4}-\d\d-\d\d\.csv$/u),
    });
    expect(atob(answer._tag === "Copied" ? answer.base64 : "")).toContain(
      '""value"":8'
    );
    expect(fakeTelegram.documents).toEqual([]);
    expect(await copiesOf(ownerId)).toHaveLength(1);
  });

  it("makes no copy when the page shows older values than the last ones", async () => {
    const { userId, ownerId, runId, pageId } = await ownerWithPage(1_170_003);
    const shown = await lastValuesOf(userId, pageId);
    await logRun(userId, runId, "5 km");
    await shownAfterOpen(userId, pageId);

    expect(await shareInTelegram(userId, shown, "pdf")).toEqual({
      _tag: "NotCopied",
      reason: newerValuesText,
    });
    expect(await copiesOf(ownerId)).toEqual([]);
  });

  it("says in plain words why there is no copy, and keeps nothing", async () => {
    const { userId, ownerId, pageId } = await ownerWithPage(1_170_004);
    const shown = await lastValuesOf(userId, pageId);
    const reasonOf = async (form: (typeof pageCopyForms)[number]) => {
      const answer = await shareInTelegram(userId, shown, form);
      return answer._tag === "NotCopied" ? answer.reason : answer._tag;
    };

    fakePagePictures.showNoTable();
    expect(await reasonOf("csv")).toBe(noTableText);
    fakePagePictures.fail();
    expect(await reasonOf("pdf")).toBe(copyFailedText);
    const agent = await agentOf(ownerId);
    await agent.setCostLimit("daily", 0);
    expect(await reasonOf("pdf")).toContain("daily cost limit is reached");
    expect(await copiesOf(ownerId)).toEqual([]);
    expect(await objectKeysOf(ownerId)).toHaveLength(1);
  });

  it("says so when Telegram refuses the file", async () => {
    const { userId, pageId } = await ownerWithPage(1_170_005);
    fakeTelegram.refuseDocuments();

    expect(
      await shareInTelegram(userId, await lastValuesOf(userId, pageId), "pdf")
    ).toEqual({ _tag: "NotCopied", reason: copyNotSentText });
  });

  it("does not give the page of another Owner", async () => {
    const { userId, pageId } = await ownerWithPage(1_170_006);
    const shown = await lastValuesOf(userId, pageId);
    const other = await ownerWithRuns(1_170_007);

    expect(await shareInTelegram(other.userId, shown, "pdf")).toEqual({
      refusal: "no_such_page",
    });
    expect(fakeTelegram.documents).toEqual([]);
  });
});

describe(
  "a File of a page that was not written to R2",
  multiTurnTimeout,
  () => {
    it("leaves no row of a copy", async () => {
      const { userId, ownerId, pageId } = await ownerWithPage(1_170_011);
      const shown = await lastValuesOf(userId, pageId);
      const before = await countOf(ownerId, "files");
      fakeFilePuts.failuresLeft = 1;

      const response = await shareInTelegram(userId, shown, "pdf").catch(
        () => "failed"
      );

      expect(response).not.toEqual({ _tag: "SentToChat" });
      expect(await countOf(ownerId, "files")).toBe(before);
      expect(await copiesOf(ownerId)).toEqual([]);
    });

    it("leaves no row of a card picture, and the card comes with no picture", async () => {
      const { userId, ownerId, runId } = await ownerWithRuns(1_170_012);
      fakeFilePuts.failuresLeft = 1;

      await callPages(userId, pageInput([distanceSource(runId)]));

      await vi.waitFor(async () => {
        expect(await countOf(ownerId, "billy_pages")).toBe(1);
      });
      expect(await countOf(ownerId, "files")).toBe(0);
      expect(await countOf(ownerId, "billy_page_files")).toBe(0);
    });
  }
);

describe("a file asked for in the chat", multiTurnTimeout, () => {
  it("comes after the reply with the values of now, and files with op find finds it", async () => {
    const { userId, ownerId, runId, pageId } = await ownerWithPage(1_170_021);
    await logRun(userId, runId, "5 km");
    scriptModel([
      {
        callTool: billyPagesToolName,
        input: { op: "copy", pageId, form: "pdf" },
      },
      { say: "The PDF comes now." },
    ]);

    await say(userId, "send it as a PDF", fakeTelegram.sent.length);

    const [document] = await documentsShown(1);
    expect(document?.filename).toMatch(/^Marathon .*\.pdf$/u);
    expect(document?.text).toContain('"value":13');
    expect(sentTexts().at(-1)).toBe("The PDF comes now.");
    const [copy] = await copiesOf(ownerId);
    scriptModel([
      { callTool: filesToolName, input: { op: "find", query: pageName } },
      { say: "I found one." },
    ]);
    await say(userId, "find my marathon file", fakeTelegram.sent.length);
    expect(toolOutputOf(filesToolName)).toContain(copy?.file_id ?? "none");
  });

  it("keeps the page too when the Owner asks only for a file", async () => {
    const { userId, ownerId, runId } = await ownerWithRuns(1_170_022);
    await logRun(userId, runId, "8 km");
    await callPages(userId, pageInput([distanceSource(runId)]));
    const [card] = await cardsShown(1);
    const pageId =
      new URL(card?.buttons?.[0]?.web_app?.url ?? "").searchParams.get(
        "page"
      ) ?? "";
    await callPages(userId, { op: "copy", pageId, form: "csv" });

    await documentsShown(1);
    expect(await countOf(ownerId, "billy_pages")).toBe(1);
  });

  it("says so when the file was not sent", async () => {
    const { userId, pageId } = await ownerWithPage(1_170_023);
    fakeTelegram.refuseDocuments();
    await callPages(userId, { op: "copy", pageId, form: "pdf" });

    await vi.waitFor(() =>
      expect(sentTexts().at(-1)).toBe(pageCopyNotSentText)
    );
  });
});

describe("a copy of a page from research", multiTurnTimeout, () => {
  it("shows the date of the result and the picture that the job kept, from the page and from the chat", async () => {
    const { userId, ownerId } = await ownerWithRuns(1_170_041);
    const pageId = await pageOfJob(userId, picturePageSteps());
    const shown = await lastValuesOf(userId, pageId);
    const { readAt } = shown.drawing.sources["found"] ?? { readAt: "none" };

    await shareInTelegram(userId, shown, "pdf");
    await callPages(userId, { op: "copy", pageId, form: "picture" });
    await documentsShown(2);

    for (const { text } of fakeTelegram.documents) {
      expect(text).toContain(`"readAt":"${readAt}"`);
      expect(text).toMatch(/"photo":"data:image\/\w+;base64,/u);
    }
    expect(await copiesOf(ownerId)).toHaveLength(2);
  });
});

describe("Forget and the copies of a page", multiTurnTimeout, () => {
  const secret = "Ana prefers falcons";

  const ownerWithSecretPage = async (userId: number) => {
    const owner = await ownerWithRuns(userId);
    await keepNote(owner.ownerId, secret, "note-secret");
    const pageId = await makePageCard(
      userId,
      pageInput(
        [notesSource(noteTexts)],
        '<h1>Notes</h1><p data-each="text in notes.texts">{{text}}</p>'
      )
    );
    return { ...owner, pageId, noteId: await noteIdOf(owner.ownerId, secret) };
  };

  it("leaves the record in no copy, in the database and in R2", async () => {
    const { userId, ownerId, pageId, noteId } =
      await ownerWithSecretPage(1_170_031);
    const shown = await lastValuesOf(userId, pageId);
    for (const form of pageCopyForms) {
      // oxlint-disable-next-line no-await-in-loop
      await shareInTelegram(userId, shown, form);
    }
    expect(await objectKeysOf(ownerId)).toHaveLength(4);
    const copies = await copiesOf(ownerId);
    expect(copies).toHaveLength(3);

    const card = await askToForget(userId, ownerId, { noteIds: [noteId] });
    await approveForget(userId, card);

    expect(await copiesOf(ownerId)).toEqual([]);
    expect(await countOf(ownerId, "files")).toBe(0);
    expect(await objectKeysOf(ownerId)).toEqual([]);
    const stored = await everyStoreText(ownerId);
    expect(stored.filter((row) => row.includes(secret))).toEqual([]);
    expect(
      stored.filter((row) =>
        copies.some(
          ({ file_id }) =>
            row.includes(file_id) && !row.startsWith("journal_entries")
        )
      )
    ).toEqual([]);
  });

  it("leaves no copy of a page that showed the text of another copy", async () => {
    const { userId, ownerId, pageId, noteId } =
      await ownerWithSecretPage(1_170_034);
    const pageOfFilesId = await makePageCard(
      userId,
      pageInput(
        [
          {
            kind: "script",
            name: "files",
            label: "Your files",
            sources: { fileExtracts: true },
            script:
              "async function run(api) { return { values: { texts: (await api.fileExtracts()).map((file) => file.text) } }; }",
          },
        ],
        '<h1>Files</h1><p data-each="text in files.texts">{{text}}</p>'
      )
    );
    await shareInTelegram(userId, await lastValuesOf(userId, pageId), "csv");
    await openPage(userId, pageOfFilesId);
    await shareInTelegram(
      userId,
      await lastValuesOf(userId, pageOfFilesId),
      "csv"
    );
    const copies = await copiesOf(ownerId);
    const texts = await Promise.all(
      copies.map(({ file_id }) => textOfCopy(ownerId, file_id))
    );
    expect(texts).toHaveLength(2);
    for (const text of texts) {
      expect(text).toContain(secret);
    }

    const card = await askToForget(userId, ownerId, { noteIds: [noteId] });
    await approveForget(userId, card);

    const stored = await everyStoreText(ownerId);
    expect(stored.filter((row) => row.includes(secret))).toEqual([]);
    expect(await copiesOf(ownerId)).toEqual([]);
    const keys = await objectKeysOf(ownerId);
    for (const { file_id } of copies) {
      expect(keys.filter((key) => key.includes(file_id))).toEqual([]);
    }
  });

  it("leaves no reply and no job result that came from a copy", async () => {
    const { userId, ownerId, pageId, noteId } =
      await ownerWithSecretPage(1_170_033);
    await shareInTelegram(userId, await lastValuesOf(userId, pageId), "csv");
    const [copy] = await copiesOf(ownerId);
    const readsCopy = {
      callTool: filesToolName,
      input: { op: "read", fileId: copy?.file_id ?? "none" },
    };
    scriptModel([readsCopy, { say: `The file says: ${secret}.` }]);
    await say(userId, "what does the file say?", fakeTelegram.sent.length);
    expect(toolOutputOf(filesToolName)).toContain(secret);
    scriptJobModel([readsCopy, finishJob(`The job found: ${secret}.`)]);
    scriptModel([handsOver, { say: "I am on it." }]);
    await say(userId, "look at the file well", fakeTelegram.sent.length);
    await waitFor(() =>
      expect(sentTexts().at(-1)).toBe(`The job found: ${secret}.`)
    );
    await waitFor(async () => {
      const jobs = await jobsOf(ownerId);
      expect(jobs.at(-1)?.status).toBe("done");
    });

    const card = await askToForget(userId, ownerId, { noteIds: [noteId] });
    await approveForget(userId, card);

    const stored = await everyStoreText(ownerId);
    expect(stored.filter((row) => row.includes(secret))).toEqual([]);
    expect(await objectKeysOf(ownerId)).toEqual([]);
  });

  it("leaves no copy that was still on its way to R2", async () => {
    const { userId, ownerId, pageId, noteId } =
      await ownerWithSecretPage(1_170_032);
    const shown = await lastValuesOf(userId, pageId);
    const upload = { started: false, released: false };
    fakeFilePuts.beforePut = async () => {
      upload.started = true;
      await vi.waitUntil(() => upload.released, { timeout: 20_000 });
    };

    const shared = shareInTelegram(userId, shown, "pdf");
    await vi.waitUntil(() => upload.started, { timeout: 5000 });
    const card = await askToForget(userId, ownerId, { noteIds: [noteId] });
    await approveForget(userId, card);
    upload.released = true;

    expect(await shared).toMatchObject({ _tag: "NotCopied" });
    expect(fakeTelegram.documents).toEqual([]);
    expect(await countOf(ownerId, "files")).toBe(0);
    expect(await objectKeysOf(ownerId)).toEqual([]);
  });
});
