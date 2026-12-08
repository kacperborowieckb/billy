import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { Notes } from "../src/notes/notes.ts";
import { updateNoteToolName } from "../src/notes/update-note-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  changedSinceMessage,
  undoReceiptItemToolName,
} from "../src/receipt/undo-receipt-item-tool.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeUntappedTools,
  fakeBurstWait,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import { press, proposalsOf } from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const seedNotes = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* seedNotesEffect() {
        const notes = yield* Notes;
        const keep = (text: string, linkedNoteIds: readonly string[] = []) =>
          notes
            .capture({
              text,
              linkedNoteIds,
              source: {
                eventId: text,
                channel: "telegram",
                conversationId: "1",
                channelMessageId: "1",
                trustLevel: "owner",
              },
            })
            .pipe(Effect.map(({ note }) => note.noteId));
        const oldFriend = yield* keep("Ana");
        const newFriend = yield* keep("Ben");
        const edited = yield* keep("Plan a dinner", [oldFriend]);
        return { edited, oldFriend, newFriend };
      })
    )
  );

type Seeded = Awaited<ReturnType<typeof seedNotes>>;

const storedNoteOf = async (ownerId: string, noteId: string) => {
  const [note] = await rowsOf(
    ownerId,
    `SELECT text, trust_level, open_loop_state, open_loop_kind FROM notes WHERE note_id = '${noteId}'`
  );
  const links = await rowsOf<{ linked: string; created_at: string }>(
    ownerId,
    `SELECT CASE from_note_id WHEN '${noteId}' THEN to_note_id ELSE from_note_id END AS linked, created_at FROM note_links WHERE '${noteId}' IN (from_note_id, to_note_id)`
  );
  return {
    ...note,
    links: links.map(({ linked }) => linked),
    linkedAt: links.map(({ created_at }) => created_at),
  };
};

const idle = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

const say = async (userId: number, ownerId: string, text: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await idle(ownerId);
};

const forwardThenSay = async (
  userId: number,
  ownerId: string,
  text: string
) => {
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: "Dinner moved to Friday",
      messageId: 78,
      forwardOrigin: {
        type: "user",
        sender_user: { id: 5, is_bot: false, first_name: "Ana" },
        date: 1_794_000_000,
      },
    })
  );
  await say(userId, ownerId, text);
};

const fullEdit = ({ edited, oldFriend, newFriend }: Seeded) => ({
  tool: updateNoteToolName,
  input: {
    noteId: edited,
    text: "Plan a lunch",
    linkedNoteIds: [newFriend],
    unlinkedNoteIds: [oldFriend],
    openLoop: { kind: "errand" },
  },
});

const editOf = (input: Record<string, unknown>) => ({
  callTools: [{ tool: updateNoteToolName, input }],
});

const scriptUndo = () =>
  scriptModel([
    {
      callTools: [{ tool: undoReceiptItemToolName, input: { itemId: "u1" } }],
    },
    { say: "Ok." },
  ]);

const lastSentText = () => fakeTelegram.sent.at(-1)?.body.text;

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeUntappedTools.add("undo_receipt_item");
});

describe("undo of a Note edit", { timeout: 60_000 }, () => {
  it("puts back the text, the links, and the missing Open Loop", async () => {
    const userId = 9700;
    const ownerId = await ownerInWarsaw(userId);
    const seeded = await seedNotes(ownerId);
    const before = await storedNoteOf(ownerId, seeded.edited);
    scriptModel([{ callTools: [fullEdit(seeded)] }, { say: "Changed." }]);
    await say(userId, ownerId, "make it a lunch with Ben");
    expect(await storedNoteOf(ownerId, seeded.edited)).toMatchObject({
      text: "Plan a lunch",
      trust_level: "owner",
      open_loop_state: "open",
      open_loop_kind: "errand",
      links: [seeded.newFriend],
    });

    scriptUndo();
    await say(userId, ownerId, "undo that");

    expect(await storedNoteOf(ownerId, seeded.edited)).toEqual(before);
    expect(lastSentText()).toBe(
      'Ok.\n\nUndone: Note put back: "Plan a dinner"'
    );
  });

  it("refuses the undo after a later edit of the same Note", async () => {
    const userId = 9701;
    const ownerId = await ownerInWarsaw(userId);
    const seeded = await seedNotes(ownerId);
    scriptModel([
      { callTools: [fullEdit(seeded)] },
      {
        callTools: [
          {
            tool: updateNoteToolName,
            input: { noteId: seeded.edited, text: "Plan a brunch" },
          },
        ],
      },
      { say: "Changed twice." },
    ]);
    await say(userId, ownerId, "lunch, no, brunch");
    const afterBoth = await storedNoteOf(ownerId, seeded.edited);

    scriptUndo();
    await say(userId, ownerId, "undo the first change");

    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      changedSinceMessage
    );
    expect(await storedNoteOf(ownerId, seeded.edited)).toEqual(afterBoth);
  });

  it("refuses the undo when the other Note removed and added the new link again", async () => {
    const userId = 9703;
    const ownerId = await ownerInWarsaw(userId);
    const seeded = await seedNotes(ownerId);
    const fromTheOtherNote = (values: Record<string, unknown>) => ({
      callTools: [
        {
          tool: updateNoteToolName,
          input: { noteId: seeded.newFriend, ...values },
        },
      ],
    });
    scriptModel([{ callTools: [fullEdit(seeded)] }, { say: "Changed." }]);
    await say(userId, ownerId, "make it a lunch with Ben");
    await passTime(60_000);
    scriptModel([
      fromTheOtherNote({ unlinkedNoteIds: [seeded.edited] }),
      fromTheOtherNote({ linkedNoteIds: [seeded.edited] }),
      { say: "Linked again." },
    ]);
    await say(userId, ownerId, "unlink Ben and link Ben again");
    const afterBoth = await storedNoteOf(ownerId, seeded.edited);

    scriptUndo();
    await say(userId, ownerId, "undo the first change");

    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      changedSinceMessage
    );
    expect(await storedNoteOf(ownerId, seeded.edited)).toEqual(afterBoth);
  });

  it("marks the Note when a tap runs an edit that an untrusted Turn offered", async () => {
    const userId = 9704;
    const ownerId = await ownerInWarsaw(userId);
    const seeded = await seedNotes(ownerId);
    scriptModel([
      {
        callTool: makeProposalToolName,
        input: {
          choices: [{ name: "Change", actions: [fullEdit(seeded)] }],
        },
      },
      { say: "Here is my offer." },
    ]);
    await forwardThenSay(userId, ownerId, "what should I change?");
    const [proposal] = await proposalsOf(ownerId);
    scriptModel([{ say: "Changed." }]);

    await press(
      userId,
      `choose0:${proposal?.pending_approval_id}`,
      Number(proposal?.channel_message_id)
    );
    await idle(ownerId);

    expect(await storedNoteOf(ownerId, seeded.edited)).toMatchObject({
      text: "Plan a lunch",
      trust_level: "untrusted",
    });
  });

  it("keeps the line of a failed link after an edit of another Note", async () => {
    const userId = 9705;
    const ownerId = await ownerInWarsaw(userId);
    const seeded = await seedNotes(ownerId);
    scriptModel([
      editOf({ noteId: seeded.edited, linkedNoteIds: ["no-such-note"] }),
      editOf({ noteId: seeded.oldFriend, text: "Ana B" }),
      { say: "Done." },
    ]);

    await say(userId, ownerId, "link it and rename Ana");

    expect(lastSentText()).toBe(
      'Done.\n\nDone: change to Note "Ana", now "Ana B"\nNot done: 1 change to a Note'
    );
  });

  it("runs in an untrusted Turn with a Receipt line, marks the Note, and puts back its Trust Level", async () => {
    const userId = 9702;
    const ownerId = await ownerInWarsaw(userId);
    const seeded = await seedNotes(ownerId);
    const before = await storedNoteOf(ownerId, seeded.edited);
    scriptModel([{ callTools: [fullEdit(seeded)] }, { say: "Changed." }]);
    scriptReviewer([{ answer: "ask", reason: "Not clear." }]);

    await forwardThenSay(userId, ownerId, "update my dinner plan");

    expect(lastSentText()).toBe(
      'Changed.\n\nDone: change to Note "Plan a dinner", now "Plan a lunch"'
    );
    expect(await rowsOf(ownerId, "SELECT 1 FROM pending_approvals")).toEqual(
      []
    );
    expect(await storedNoteOf(ownerId, seeded.edited)).toMatchObject({
      text: "Plan a lunch",
      trust_level: "untrusted",
    });

    scriptReviewer([{ answer: "allow" }]);
    scriptUndo();
    await say(userId, ownerId, "undo that");

    expect(await storedNoteOf(ownerId, seeded.edited)).toEqual(before);
  });
});
