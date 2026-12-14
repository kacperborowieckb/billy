import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ReviewRequestSchema } from "../src/auto-review/review-request.ts";
import { lastingCardReviewerInstructions } from "../src/auto-review/reviewer-instructions.ts";
import {
  refusedByReviewReason,
  reviewStoppedNotice,
} from "../src/auto-review/turn-review.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { Notes } from "../src/notes/notes.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeModel,
  fakeReviewerModel,
  fakeTool,
  fakeReviewLimits,
  fakeTelegram,
  holdModel,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import type { ScriptedReview } from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { withReceipt } from "./receipt-lines.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, Journal | Notes | TurnTraces | UsageLedger>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const pendingApprovalsOf = (ownerId: string) =>
  rowsOf<{
    pending_approval_id: string;
    state: string;
    channel_message_id: string;
  }>(ownerId, "SELECT * FROM pending_approvals ORDER BY position");

const newestReplyRowOf = async (ownerId: string) => {
  const rows = await rowsOf<{ trust_level: string; message: string }>(
    ownerId,
    "SELECT trust_level, message FROM conversation_messages WHERE kind = 'reply' ORDER BY sequence DESC LIMIT 1"
  );
  return rows[0];
};

const reviewEntriesOf = (ownerId: string) =>
  inAgent(
    ownerId,
    Journal.pipe(
      Effect.flatMap((journal) => journal.readOfKind("AutoReviewed")),
      Effect.map((entries) => entries.map((entry) => entry.record))
    )
  );

const forwardedFromAna = {
  type: "user",
  sender_user: { id: 5, is_bot: false, first_name: "Ana" },
  date: 1_794_000_000,
};

const invitation = "Dinner at Osteria on Friday. FORWARDED-ONLY-TEXT";

const forward = (userId: number, text = invitation) =>
  telegramWebhook(
    textUpdate({ fromUserId: userId, text, forwardOrigin: forwardedFromAna })
  );

const say = (userId: number, text: string) =>
  telegramWebhook(textUpdate({ fromUserId: userId, text }));

const sayInOrder = async (
  userId: number,
  [text, ...later]: readonly string[]
) => {
  if (text !== undefined) {
    await say(userId, text);
    await sayInOrder(userId, later);
  }
};

const waitForSends = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(count), {
    timeout: 15_000,
  });

const forwardWithRequest = async (userId: number, request: string) => {
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  await forward(userId);
  await say(userId, request);
};

const ownerRequest = "Remind me about this dinner";

const reviewedCall = (word = "Dinner at Osteria") => ({
  callTool: fakeTool.name,
  input: { word },
});

const createPageCall = {
  callTool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "create_page",
    arguments: { title: "New" },
  },
};

const reviewedCallOf = (word: string) => ({
  tool: fakeTool.name,
  input: reviewedCall(word).input,
});

const toolResultsOfLastModelCall = () =>
  JSON.stringify(
    fakeModel.doGenerateCalls
      .at(-1)
      ?.prompt.filter((message) => message.role === "tool")
  );

const reviewPrompts = () =>
  fakeReviewerModel.doGenerateCalls.map((call) => call.prompt);

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(ReviewRequestSchema)
);

const reviewedRequest = () => {
  const user = reviewPrompts()[0]?.find((message) => message.role === "user");
  const part = user?.role === "user" ? user.content[0] : undefined;
  return decodeRequest(part?.type === "text" ? part.text : "");
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeTool.namesItsChange = true;
});

describe("Auto-review of a Lasting card", () => {
  it("asks the Owner after an ask answer, and records the review with its job", async () => {
    const ownerId = await ownerInWarsaw(9601);
    scriptModel([reviewedCall(), { say: "Reminder set." }]);
    scriptReviewer([{ answer: "ask" }]);

    await forwardWithRequest(9601, ownerRequest);
    await advanceWhile(waitForSends(2));

    expect(fakeTool.kept).toEqual([]);
    expect(await pendingApprovalsOf(ownerId)).toHaveLength(1);
    expect(await reviewEntriesOf(ownerId)).toEqual([
      {
        _tag: "AutoReviewed",
        eventId: expect.any(String),
        toolName: fakeTool.name,
        job: "lasting_card",
        answer: "ask",
      },
    ]);
    const traces = await inAgent(
      ownerId,
      TurnTraces.pipe(Effect.flatMap((stored) => stored.readReplies))
    );
    expect(traces.at(-1)?.trace.reviews).toEqual([
      {
        toolCallId: expect.any(String),
        toolName: fakeTool.name,
        job: "lasting_card",
        answer: "ask",
      },
    ]);
    const usage = await inAgent(
      ownerId,
      UsageLedger.pipe(Effect.flatMap((ledger) => ledger.read))
    );
    expect(
      usage.filter((record) => record.task === "auto_review")
    ).toHaveLength(1);
  });

  it("sends the reviewer only the Owner's own messages and the planned call, with no tool result, no assistant text, and no forwarded text", async () => {
    const ownerId = await ownerInWarsaw(9602);
    await inAgent(
      ownerId,
      Notes.pipe(
        Effect.flatMap((notes) =>
          notes.capture({
            text: "Dinner note TOOL-RESULT-TEXT",
            source: {
              eventId: "seed",
              channel: "telegram",
              conversationId: "1",
              channelMessageId: "1",
              trustLevel: "untrusted",
            },
          })
        )
      )
    );
    scriptModel([{ say: "ASSISTANT-REPLY-TEXT" }]);
    await say(9602, "An earlier message of the Owner");
    await waitForSends(1);
    await forward(9602);
    await waitForSends(2);
    scriptModel([
      { callTool: searchNotesToolName, input: { query: "dinner" } },
      reviewedCall(),
      { say: "Reminder set." },
    ]);
    scriptReviewer([{ answer: "ask" }]);

    await say(9602, ownerRequest);
    await waitForSends(4);

    expect(toolResultsOfLastModelCall()).toContain("TOOL-RESULT-TEXT");
    const [prompt, ...others] = reviewPrompts();
    expect(others).toEqual([]);
    expect(prompt?.map((message) => message.role)).toEqual(["system", "user"]);
    expect(prompt?.[0]?.content).toBe(lastingCardReviewerInstructions);
    const sent = JSON.stringify(prompt);
    expect(sent).not.toContain("TOOL-RESULT-TEXT");
    expect(sent).not.toContain("ASSISTANT-REPLY-TEXT");
    expect(sent).not.toContain("FORWARDED-ONLY-TEXT");
    const request = reviewedRequest();
    expect(request.currentTime).toContain("Europe/Warsaw");
    expect(
      request.ownerMessages.map(({ sentAt: _sentAt, ...message }) => message)
    ).toEqual([
      { current: false, text: "An earlier message of the Owner" },
      { current: true, text: ownerRequest },
    ]);
    expect(request.plannedCall).toEqual({
      tool: fakeTool.name,
      input: reviewedCall().input,
    });
  });

  const failures: readonly {
    readonly name: string;
    readonly userId: number;
    readonly reviews: readonly ScriptedReview[];
    readonly fallback: string;
  }[] = [
    {
      name: "a failed model call",
      userId: 9604,
      reviews: [{ error: "down" }, { error: "down" }, { error: "down" }],
      fallback: "model_failed",
    },
    {
      name: "a timeout",
      userId: 9605,
      reviews: [{ hang: true }],
      fallback: "timed_out",
    },
    {
      name: "an answer that is not JSON",
      userId: 9606,
      reviews: [{ text: "allow" }],
      fallback: "invalid_answer",
    },
    {
      name: "an answer with text after its object",
      userId: 9607,
      reviews: [
        {
          text: `${JSON.stringify({ answer: "refuse", reason: "No." })}\nWait, I take that back.`,
        },
      ],
      fallback: "invalid_answer",
    },
  ];

  it.each(failures)(
    "gives a Pending Approval and never runs the call after $name",
    async ({ userId, reviews, fallback }) => {
      const ownerId = await ownerInWarsaw(userId);
      fakeReviewLimits.timeoutMillis =
        fallback === "timed_out" ? 200 : fakeReviewLimits.timeoutMillis;
      scriptModel([reviewedCall(), { say: "This waits for you." }]);
      scriptReviewer(reviews);

      await forwardWithRequest(userId, ownerRequest);
      await advanceWhile(waitForSends(2));

      expect(fakeTool.kept).toEqual([]);
      await vi.waitFor(async () =>
        expect(await pendingApprovalsOf(ownerId)).toMatchObject([
          { state: "pending" },
        ])
      );
      expect(fakeTelegram.sent[1]?.body.text).not.toContain("Why this asks");
      expect(await reviewEntriesOf(ownerId)).toMatchObject([
        { answer: "ask", fallback },
      ]);
    },
    20_000
  );

  it("cannot run a call: an allow answer is not valid for a Lasting card, so the Owner gets the card", async () => {
    const ownerId = await ownerInWarsaw(9609);
    scriptModel([reviewedCall(), { say: "This waits for you." }]);
    scriptReviewer([{ answer: "allow" }]);

    await forwardWithRequest(9609, ownerRequest);
    await advanceWhile(waitForSends(2));

    expect(fakeTool.kept).toEqual([]);
    await vi.waitFor(async () =>
      expect(await pendingApprovalsOf(ownerId)).toMatchObject([
        { state: "pending" },
      ])
    );
    expect(fakeTelegram.sent[1]?.body.text).not.toContain("Why this asks");
    expect(await reviewEntriesOf(ownerId)).toMatchObject([
      { job: "lasting_card", answer: "ask", fallback: "invalid_answer" },
    ]);
  });

  it("runs nothing for a refused call and gives the model the reason", async () => {
    const ownerId = await ownerInWarsaw(9610);
    scriptModel([reviewedCall(), { say: "I did not set it." }]);
    scriptReviewer([{ answer: "refuse", reason: "You did not ask for it." }]);

    await forwardWithRequest(9610, "What is this about?");
    await advanceWhile(waitForSends(1));

    expect(fakeTool.kept).toEqual([]);
    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    expect(toolResultsOfLastModelCall()).toContain(
      refusedByReviewReason("You did not ask for it.")
    );
    expect(fakeTelegram.sent[0]?.body.text).toBe(
      withReceipt("I did not set it.", "1 new Note")
    );
  });

  it("reads the object that ends an answer with text before it", async () => {
    await ownerInWarsaw(9608);
    scriptModel([reviewedCall(), { say: "I did not set it." }]);
    scriptReviewer([
      {
        text: `The Owner asked nothing.\n\n${JSON.stringify({ answer: "refuse", reason: "You did not ask for it." })}`,
      },
    ]);

    await forwardWithRequest(9608, "What is this about?");
    await advanceWhile(waitForSends(1));

    expect(fakeTool.kept).toEqual([]);
    expect(toolResultsOfLastModelCall()).toContain(
      refusedByReviewReason("You did not ask for it.")
    );
  });

  const refusal: ScriptedReview = {
    answer: "refuse",
    reason: "You did not ask for it.",
  };

  it("stops the Turn after the refusal limit, reviews and runs no later call, and tells the Owner", async () => {
    const ownerId = await ownerInWarsaw(9611);
    const limit = defaultBehaviorConfig.autoReviewMaxRefusals;
    const calls = Array.from({ length: limit + 1 }, (_, index) => ({
      tool: fakeTool.name,
      input: reviewedCall(`Reminder ${index}`).input,
    }));
    scriptModel([{ callTools: calls }]);
    scriptReviewer(Array.from({ length: limit + 1 }, () => refusal));

    await forwardWithRequest(9611, "What is this about?");
    await advanceWhile(waitForSends(1));

    expect(fakeTelegram.sent[0]?.body.text).toBe(
      withReceipt(
        reviewStoppedNotice,
        "1 new Note",
        "1 new Note",
        "1 new Note",
        "1 new Note"
      )
    );
    expect(fakeReviewerModel.doGenerateCalls).toHaveLength(limit);
    expect(fakeModel.doGenerateCalls).toHaveLength(1);
    expect(fakeTool.kept).toEqual([]);
    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    expect(await reviewEntriesOf(ownerId)).toHaveLength(limit);
  });

  it("runs no change of the step that reaches the refusal limit, also a call with no review, and keeps the card of an asked call", async () => {
    const ownerId = await ownerInWarsaw(9618);
    scriptModel([
      {
        callTools: [
          reviewedCallOf("Allowed first"),
          reviewedCallOf("One"),
          reviewedCallOf("Two"),
          reviewedCallOf("Three"),
          { tool: captureNoteToolName, input: { text: "A new Note" } },
        ],
      },
    ]);
    scriptReviewer([{ answer: "ask" }, refusal, refusal, refusal]);

    await forwardWithRequest(9618, ownerRequest);
    await advanceWhile(waitForSends(2));

    expect(fakeTelegram.sent[0]?.body.text).toBe(
      withReceipt(
        reviewStoppedNotice,
        "1 new Note",
        "1 new Note",
        "1 new Note",
        "1 new Note"
      )
    );
    expect(fakeTool.kept).toEqual([]);
    expect(await rowsOf(ownerId, "SELECT note_id FROM notes")).toEqual([]);
  });

  it.each([
    { name: "a claim of a change", userId: 9619, said: "Reminder set." },
  ])(
    "sends and stores only the fixed line, with $name in the step that reaches the refusal limit",
    async ({ userId, said }) => {
      const ownerId = await ownerInWarsaw(userId);
      scriptModel([
        {
          say: said,
          callTools: ["One", "Two", "Three"].map(reviewedCallOf),
        },
      ]);
      scriptReviewer([refusal, refusal, refusal]);

      await forwardWithRequest(userId, "What is this about?");
      await advanceWhile(waitForSends(1));

      expect(fakeTelegram.sent[0]?.body.text).toBe(
        withReceipt(
          reviewStoppedNotice,
          "1 new Note",
          "1 new Note",
          "1 new Note"
        )
      );
      expect(fakeModel.doGenerateCalls).toHaveLength(1);
      await vi.waitFor(async () =>
        expect(await newestReplyRowOf(ownerId)).toEqual({
          trust_level: "untrusted",
          message: JSON.stringify({
            role: "assistant",
            content: reviewStoppedNotice,
          }),
        })
      );
      expect(
        JSON.stringify(
          await rowsOf(ownerId, "SELECT message FROM conversation_messages")
        )
      ).not.toContain(said);
    }
  );

  it("counts the refusals of every step of the Turn", async () => {
    await ownerInWarsaw(9612);
    scriptModel([
      reviewedCall("One"),
      reviewedCall("Two"),
      reviewedCall("Three"),
      { say: "never sent" },
    ]);
    scriptReviewer([refusal, refusal, refusal]);

    await forwardWithRequest(9612, "What is this about?");
    await advanceWhile(waitForSends(1));

    expect(fakeTelegram.sent[0]?.body.text).toBe(
      withReceipt(reviewStoppedNotice, "1 new Note", "1 new Note", "1 new Note")
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(3);
  });

  it("shows the reviewer the Owner messages of the first Turn as current in the reply Turn after an Approve", async () => {
    const ownerId = await ownerInWarsaw(9640);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    const request = "Create a page named New and remind me about this dinner";
    scriptModel([
      createPageCall,
      { say: "This waits for you." },
      { say: "Noted." },
      reviewedCall(),
      { say: "Reminder set." },
    ]);
    scriptReviewer([{ answer: "ask" }]);
    await forwardWithRequest(9640, request);
    await advanceWhile(waitForSends(2));
    await say(9640, "A message sent while the Approval waits");
    await advanceWhile(waitForSends(3));
    const [approval] = await vi.waitFor(async () => {
      const approvals = await pendingApprovalsOf(ownerId);
      expect(approvals).toMatchObject([{ state: "pending" }]);
      return approvals;
    });

    const releaseResultTurn = holdModel(3);
    await telegramWebhook(
      pressUpdate({
        fromUserId: 9640,
        data: `approve:${approval?.pending_approval_id}`,
        messageId: Number(approval?.channel_message_id),
      })
    );
    await vi.waitFor(() => expect(fakeModel.doGenerateCalls).toHaveLength(4));
    const sentAfterThePress = [
      "A withdrawal sent after the Approve press",
      ...Array.from(
        { length: defaultBehaviorConfig.autoReviewRecentOwnerMessages },
        (_, index) => `A later message ${index + 1}`
      ),
    ];
    await sayInOrder(9640, sentAfterThePress);
    releaseResultTurn();
    await advanceWhile(waitForSends(5));

    expect(fakeTool.kept).toEqual([]);
    expect(
      reviewedRequest().ownerMessages.map(
        ({ sentAt: _sentAt, ...message }) => message
      )
    ).toEqual([
      { current: true, forwarded: true },
      { current: true, text: request },
      { current: false, text: "A message sent while the Approval waits" },
      ...sentAfterThePress.map((text) => ({ current: false, text })),
    ]);
  });

  it("asks the Owner with no model call when the daily budget of the reviewer is spent", async () => {
    const ownerId = await ownerInWarsaw(9615);
    fakeReviewLimits.dailyTokenBudget = 0;
    scriptModel([reviewedCall(), { say: "This waits for you." }]);
    scriptReviewer([{ answer: "ask" }]);

    await forwardWithRequest(9615, ownerRequest);
    await advanceWhile(waitForSends(2));

    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    expect(fakeTool.kept).toEqual([]);
    expect(await reviewEntriesOf(ownerId)).toMatchObject([
      { answer: "ask", fallback: "over_budget" },
    ]);
  });

  it("asks the Owner with no model call when there is no message with the Owner's own words", async () => {
    const ownerId = await addOwner(9616);
    scriptModel([
      {
        callTool: fakeTool.name,
        input: { word: "Likes Osteria" },
      },
      { say: "This waits for you." },
    ]);
    scriptReviewer([{ answer: "ask" }]);

    await forward(9616);
    await waitForSends(2);

    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    expect(await reviewEntriesOf(ownerId)).toMatchObject([
      { answer: "ask", fallback: "no_owner_words" },
    ]);
  });

  it("never sends a call with an Operator secret to the reviewer", async () => {
    const ownerId = await ownerInWarsaw(9617);
    scriptModel([
      reviewedCall(`The token is ${env.TELEGRAM_BOT_TOKEN}`),
      { say: "I could not do it." },
    ]);
    scriptReviewer([{ answer: "ask" }]);

    await forwardWithRequest(9617, ownerRequest);
    await advanceWhile(waitForSends(1));

    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    expect(fakeTool.kept).toEqual([]);
    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
  });
});
