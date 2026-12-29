import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AddInviteResponse,
  InviteList,
} from "../src/edge/operator-contract.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { redactedMark } from "../src/tracing/redactor.ts";
import { messagesHashOf } from "../src/tracing/traced-request.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import type { ModelTurnTrace } from "../src/tracing/turn-trace.ts";
import { fakeTelegram, fakeTool, resetFakes, scriptModel } from "./fakes.ts";
import { agentOf, execute, rowsOf } from "./forget-test-agent.ts";
import { labRequest, labRunsOf, openLabRun } from "./lab-routes.ts";
import {
  addOwner,
  pressUpdate,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const htmlText = '<img src="https://made-up.example/x.png"><script>1</script>';

const tracedRunsOf = async (ownerId: string) => {
  const runs = await labRunsOf(ownerId);
  return runs.filter(({ id }) => id.startsWith("trace-"));
};

const runCountIs = (ownerId: string, count: number) =>
  vi.waitFor(async () =>
    expect(await tracedRunsOf(ownerId)).toHaveLength(count)
  );

const ownerWithReply = async (userId: number, text = "Water the plants?") => {
  const ownerId = await addOwner(userId);
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await runCountIs(ownerId, 1);
  return ownerId;
};

const newestRunOf = async (ownerId: string) => {
  const [newest] = await tracedRunsOf(ownerId);
  if (newest === undefined) {
    throw new Error("The Owner has no run");
  }
  return openLabRun(ownerId, newest.id);
};

const keepsLikeTheReply = async (
  ownerId: string,
  changes: Partial<ModelTurnTrace>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* keepsLikeTheReplyEffect() {
        const traces = yield* TurnTraces;
        const [reply] = yield* traces.readReplies;
        if (reply === undefined) {
          throw new Error("The Owner has no reply");
        }
        yield* traces.recordModelTurn({
          trace: {
            ...reply.trace,
            eventId: crypto.randomUUID(),
            ...changes,
          } as ModelTurnTrace,
          requestParts: [],
          stepResponses: [],
        });
      })
    )
  );

const operatorRequest = (
  path: string,
  init: { readonly method?: string; readonly body?: string } = {}
) =>
  sendToEdge(
    new Request(`https://agent.test${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPERATOR_TOKEN}`,
      },
    })
  );

const namesTheBot = () =>
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const request = new Request(input, init);
    return request.url.endsWith("/getMe")
      ? Promise.resolve(
          Response.json({ ok: true, result: { username: "billy_test_bot" } })
        )
      : fakeTelegram.fetch(request);
  });

const ownerWhoJoined = async (userId: number) => {
  namesTheBot();
  const added = await operatorRequest("/operator/invites", {
    method: "POST",
    body: JSON.stringify({ friendLabel: "Robin", inviterName: "Alex" }),
  });
  const { link } = await added.json<AddInviteResponse>();
  const code = new URL(link).searchParams.get("start") ?? "";
  await telegramWebhook(
    pressUpdate({ fromUserId: userId, data: `join:${code}`, messageId: 9001 })
  );
  return await vi.waitFor(async () => {
    const listed = await operatorRequest("/operator/invites");
    const { invites } = await listed.json<InviteList>();
    const joined = invites.find(({ ownerId }) => ownerId !== null);
    if (typeof joined?.ownerId !== "string") {
      throw new TypeError("The friend did not join");
    }
    return joined.ownerId;
  });
};

const statusOf = async (
  path: "runs" | "run",
  query: Record<string, string>
) => {
  const { status } = await labRequest(path, query);
  return status;
};

beforeEach(resetFakes);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the content routes of Billy Lab", () => {
  it.each([null, "wrong-token"])(
    "refuse the token %s with no content",
    async (token) => {
      const ownerId = await ownerWithReply(token === null ? 13_351 : 13_352);

      const refused = await Promise.all([
        labRequest("runs", { ownerId }, token),
        labRequest("run", { ownerId, run: "trace-1" }, token),
      ]);

      expect(refused.map(({ status }) => status)).toEqual([401, 401]);
      expect(await Promise.all(refused.map((one) => one.text()))).toEqual([
        "",
        "",
      ]);
    }
  );

  it("refuse an Owner who joined with an Invite, and answer for the Operator", async () => {
    const friendId = await ownerWhoJoined(13_353);
    const ownerId = await ownerWithReply(13_354);
    await telegramWebhook(
      textUpdate({ fromUserId: 13_353, text: "A private plan" })
    );
    const answers = await Promise.all([
      labRequest("runs", { ownerId: friendId }),
      labRequest("run", { ownerId: friendId, run: "trace-1" }),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([403, 403]);
    const texts = await Promise.all(answers.map((answer) => answer.text()));
    expect(texts.join("")).not.toContain("private plan");
    expect(await statusOf("runs", { ownerId })).toBe(200);
  });

  it("answer 404 for an unknown Owner and an unknown run, and are never cached", async () => {
    const ownerId = await ownerWithReply(13_355);
    expect(await statusOf("runs", { ownerId: "nobody" })).toBe(404);
    expect(await statusOf("run", { ownerId, run: "trace-999" })).toBe(404);
    expect(await statusOf("run", { ownerId, run: "wake-none" })).toBe(404);
    expect(await statusOf("run", { ownerId })).toBe(400);
    const { headers } = await labRequest("runs", { ownerId });
    expect(headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("the list of runs", () => {
  it("holds a reply, a silent, a held, a superseded, and a failed run with the reason", async () => {
    const ownerId = await ownerWithReply(13_361);
    scriptModel([{ callTool: staySilentToolName, input: {} }]);
    await telegramWebhook(textUpdate({ fromUserId: 13_361, text: "ok" }));
    await runCountIs(ownerId, 2);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        TurnTraces.pipe(
          Effect.flatMap((traces) =>
            traces.record({
              task: "proactive_hold",
              eventId: "held-event",
              result: "proactive_message_held",
              scheduleId: "schedule-1",
              dueAt: "2026-12-29T02:00:00.000Z",
              heldUntil: "2026-12-29T07:00:00.000Z",
              reason: "quiet_hours",
            })
          )
        )
      )
    );
    await keepsLikeTheReply(ownerId, {
      restart: { coveredEventIds: ["a"], newEventIds: ["b"] },
    });
    await keepsLikeTheReply(ownerId, { error: "The model did not answer" });

    const runs = await labRunsOf(ownerId);

    expect(runs.map(({ outcome }) => outcome)).toEqual([
      "failed",
      "superseded",
      "held",
      "silent",
      "replied",
    ]);
    expect(runs.map(({ reason }) => reason)).toEqual([
      "The model did not answer",
      expect.stringContaining("New messages came"),
      expect.stringContaining("2026-12-29T07:00:00.000Z"),
      "The model chose to send nothing.",
      null,
    ]);
  });

  it("holds a wake that left no Trace", async () => {
    const ownerId = await ownerWithReply(13_362);
    await execute(ownerId, [
      "INSERT INTO wake_reasons (event_id, subject_kind, subject_id, reason, woke_at) VALUES ('look-1', 'goal_plan', 'goal-1', 'nothing_useful', '2036-01-01T00:00:00.000Z')",
    ]);

    const [wake] = await labRunsOf(ownerId);

    expect(wake).toMatchObject({
      id: "wake-look-1",
      kind: "wake_goal_plan",
      outcome: "silent",
    });
    expect(await openLabRun(ownerId, "wake-look-1")).toMatchObject({
      request: { state: "not_kept" },
      wakes: [{ subjectId: "goal-1" }],
    });
  });
});

describe("an open run", () => {
  it("has the exact request, each tool call with its gate, and what the Owner got", async () => {
    scriptModel([
      { callTool: fakeTool.name, input: { word: "plants" } },
      { say: htmlText },
    ]);
    const ownerId = await ownerWithReply(13_371, htmlText);

    const opened = await newestRunOf(ownerId);

    expect(opened.request).toMatchObject({
      state: "kept",
      moment: {
        system: { marks: [] },
        toolDefinitions: { marks: [] },
        messages: [{ marks: [] }, { marks: [] }, { marks: [] }],
      },
    });
    expect(JSON.stringify(opened.request)).toContain("<script>1</script>");
    expect(opened.steps).toMatchObject([
      {
        response: { marks: [], content: [{ role: "assistant" }, {}] },
        toolCalls: [{ name: fakeTool.name, input: '{"word":"plants"}' }],
      },
      {
        response: { marks: [], content: [{ role: "assistant" }] },
        toolCalls: [],
      },
    ]);
    expect(opened.steps[0]?.toolCalls[0]?.gate.reason).not.toBe("");
    expect(opened.ownerGot).toMatchObject({ result: "sent", text: htmlText });
  });

  it("marks a changed part and a part that a Forget removed, and shows neither", async () => {
    const ownerId = await ownerWithReply(13_372);
    await execute(ownerId, [
      "UPDATE trace_request_parts SET content = replace(content, 'a', 'b') WHERE kind = 'system'",
      "UPDATE trace_request_parts SET content = 'Forgotten', removed_by_forget = 1 WHERE kind = 'owner_context'",
    ]);

    const { request } = await newestRunOf(ownerId);

    expect(request).toMatchObject({
      moment: {
        system: { content: null, marks: ["changed"] },
        messages: [
          {
            section: "owner_context",
            content: null,
            marks: ["removed_by_forget"],
          },
          { marks: [] },
          { marks: [] },
        ],
      },
    });
  });

  it("removes a secret from each text", async () => {
    const ownerId = await ownerWithReply(13_373);
    await keepsLikeTheReply(ownerId, {
      error: `No answer for ${env.OPERATOR_TOKEN}`,
    });

    const text = JSON.stringify([
      await labRunsOf(ownerId),
      await newestRunOf(ownerId),
    ]);

    expect(text).toContain(redactedMark);
    expect(text).not.toContain(env.OPERATOR_TOKEN);
  });

  it("marks the thinking that a run from before 2026-12-11 sent and that is left out", async () => {
    const ownerId = await ownerWithReply(13_374);
    const [stored] = await rowsOf<{ record: string }>(
      ownerId,
      "SELECT record FROM turn_traces"
    );
    const trace = JSON.parse(stored?.record ?? "{}") as {
      request: { system?: string };
    };
    const thinking = [
      {
        role: "assistant" as const,
        content: [
          { type: "reasoning" as const, text: "An old thought" },
          { type: "text" as const, text: "Hello" },
        ],
      },
    ];
    const tailHash = await Effect.runPromise(messagesHashOf(thinking));
    const record = JSON.stringify({
      ...trace,
      request: { ...trace.request, tail: thinking, tailHash },
    });
    await execute(ownerId, [
      "DROP TRIGGER turn_traces_no_update",
      `UPDATE turn_traces SET recorded_at = '2026-12-01T10:00:00.000Z', record = '${record.replaceAll("'", "''")}'`,
    ]);

    const { request } = await newestRunOf(ownerId);

    expect(request).toMatchObject({
      moment: { messages: [{}, {}, { marks: ["thinking_left_out"] }] },
    });
    expect(JSON.stringify(request)).not.toContain("An old thought");
  });
});
