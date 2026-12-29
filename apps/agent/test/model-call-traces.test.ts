import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Fiber } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { Reviewer } from "../src/auto-review/reviewer.ts";
import { contactDetailMark } from "../src/contact-details/contact-detail-mask.ts";
import { ContactDetails } from "../src/contact-details/contact-details.ts";
import type { OpenedLabRun } from "../src/lab/lab-run-schema.ts";
import { ModelGateway } from "../src/model-gateway/model-gateway.ts";
import type { ModelTask } from "../src/model-gateway/model-provider.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { removedFromTrace } from "../src/tracing/read-tool-trace.ts";
import { redactedMark } from "../src/tracing/redactor.ts";
import { TraceRetentionDaysSchema } from "../src/tracing/trace-retention-days.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeTraceRetention, holdModel, scriptModel } from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  execute,
  keepNote,
  noteIdOf,
  rowsOf,
} from "./forget-test-agent.ts";
import { waitFor } from "./job-start-flow.ts";
import { labRunsOf, openLabRun } from "./lab-routes.ts";
import {
  compactedChat,
  jobThatPreparesAForm,
  nightReview,
  reviewedCall,
  startsClean,
  startsMorningClean,
} from "./request-comparison/model-task-runs.ts";
import { addOwner } from "./telegram-requests.ts";
import { onlyTheRetentionAlarm } from "./trace-retention-alarm.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";
import { fakeTurnServicesOf } from "./worker.ts";

const slow = { timeout: 60_000 };

const withModel = async <A, E>(
  ownerId: string,
  work: Effect.Effect<A, E, ModelGateway | Reviewer>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      work.pipe(Effect.provide(fakeTurnServicesOf(OwnerIdSchema.make(ownerId))))
    )
  );

const callsModel = (
  ownerId: string,
  { task = "compaction", text = "Hello" }: { task?: ModelTask; text?: string }
) =>
  withModel(
    ownerId,
    ModelGateway.use(({ generate }) =>
      generate({
        task,
        eventId: "helper-event",
        system: `System text of ${task}`,
        messages: [{ role: "user", content: text }],
        stepLimit: 1,
      })
    ).pipe(
      Effect.map((reply) => reply.text),
      Effect.catch(() => Effect.succeed("failed"))
    )
  );

const openedCallsOf = async (ownerId: string) => {
  const runs = await labRunsOf(ownerId);
  return Promise.all(
    runs
      .filter(({ id }) => id.startsWith("call-"))
      .map(({ id }) => openLabRun(ownerId, id))
  );
};

const callOfKind = async (ownerId: string, kind: string) => {
  const calls = await openedCallsOf(ownerId);
  const call = calls.find(({ run }) => run.kind === kind);
  if (call === undefined) {
    throw new Error(`No model call of the kind ${kind} has a Trace`);
  }
  return call;
};

const marksOfTail = ({ request }: OpenedLabRun) =>
  request.state === "kept" ? request.moment.messages[0]?.marks : undefined;

const storedCallsOf = (ownerId: string) =>
  rowsOf<{ sequence: number; content: string; recorded_at: string }>(
    ownerId,
    "SELECT sequence, content, recorded_at FROM model_call_traces ORDER BY sequence"
  );

const daysAgo = (days: number) =>
  DateTime.formatIso(DateTime.subtract(DateTime.nowUnsafe(), { days }));

const eventOfMessage = async (ownerId: string, text: string) => {
  const [row] = await rowsOf<{ event_id: string }>(
    ownerId,
    `SELECT event_id FROM conversation_messages WHERE message LIKE '%${text}%' ORDER BY sequence LIMIT 1`
  );
  if (row === undefined) {
    throw new Error(`No message has the text ${text}`);
  }
  return row.event_id;
};

const forgetsMessage = async (
  userId: number,
  ownerId: string,
  text: string
) => {
  await keepNote(ownerId, "To forget", await eventOfMessage(ownerId, text));
  await approveForget(
    userId,
    await askToForget(userId, ownerId, {
      noteIds: [await noteIdOf(ownerId, "To forget")],
    })
  );
};

const marksWithNothingForgotten = async (
  ownerId: string,
  kind: string,
  fact: string
) => {
  const runs = await labRunsOf(ownerId);
  const opened = await Promise.all(
    runs.map(({ id }) => openLabRun(ownerId, id))
  );
  expect(JSON.stringify(opened)).not.toContain(fact);
  const stored = await everyStoreText(ownerId);
  expect(stored.filter((row) => row.includes(fact))).toEqual([]);
  return opened.filter(({ run }) => run.kind === kind).map(marksOfTail);
};

beforeEach(startsClean);

describe("a Forget of a fact that a model call read", slow, () => {
  it.each([
    {
      kind: "compaction",
      userId: 1_337_001,
      fact: "message 1",
      words: "message 1",
      runForOwner: compactedChat,
      marksAfter: [["removed_by_forget"]],
    },
    {
      kind: "auto_review",
      userId: 1_337_002,
      fact: "Osteria",
      words: "this dinner",
      runForOwner: reviewedCall,
      marksAfter: [],
    },
  ])(
    "removes the request of $kind, or marks it when another Turn made it",
    async ({ kind, userId, fact, words, runForOwner, marksAfter }) => {
      const ownerId = await runForOwner(userId);
      expect(JSON.stringify(await callOfKind(ownerId, kind))).toContain(fact);

      await forgetsMessage(userId, ownerId, words);

      expect(await marksWithNothingForgotten(ownerId, kind, fact)).toEqual(
        marksAfter
      );
    }
  );

  it("keeps no content of a call that was running at that time", async () => {
    const ownerId = await addOwner(1_337_004);
    scriptModel([{ say: "It is about Falcon" }]);
    const release = holdModel();
    const answered = callsModel(ownerId, { text: "The Falcon lease" });
    await execute(ownerId, [
      "INSERT INTO journal_entries (owner_id, recorded_at, event_id, kind, record) SELECT 'o', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'forget-1', 'Forgotten', '{}'",
    ]);
    release();

    expect(await answered).toBe("It is about Falcon");
    expect(JSON.stringify(await storedCallsOf(ownerId))).not.toContain(
      "Falcon"
    );
    expect(marksOfTail(await callOfKind(ownerId, "compaction"))).toEqual([
      "removed_by_forget",
    ]);
  });
});

describe("the Night Review", slow, () => {
  useFakeClock();
  beforeEach(startsMorningClean);

  it("links its model calls both ways, and a Forget removes what they read", async () => {
    const userId = 1_337_011;
    const fact = "learn Spanish this year";
    const ownerId = await nightReview(userId);
    const runs = await labRunsOf(ownerId);
    const review = await openLabRun(
      ownerId,
      runs.find(({ kind }) => kind === "night_review")?.id ?? ""
    );
    const memory = await callOfKind(ownerId, "memory_review");

    expect(review.request).toEqual({ state: "in_helper_calls" });
    expect(review.sameEvent.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["memory review", "outcome review"])
    );
    expect(memory.sameEvent.map(({ id }) => id)).toContain(review.run.id);
    expect(JSON.stringify(memory)).toContain(fact);

    await forgetsMessage(userId, ownerId, fact);

    expect(
      await marksWithNothingForgotten(ownerId, "memory_review", fact)
    ).toEqual([["removed_by_forget"]]);
  });
});

describe("the content of a model call", slow, () => {
  it.each<{ task: ModelTask; userId: number }>([
    { task: "memory_review", userId: 1_337_021 },
    { task: "compaction", userId: 1_337_022 },
    { task: "auto_review", userId: 1_337_023 },
    { task: "style_writer", userId: 1_337_024 },
    { task: "quiet_look", userId: 1_337_025 },
  ])(
    "of $task has no Contact Detail value and no secret",
    async ({ task, userId }) => {
      const phone = "+48 555 010 203";
      const ownerId = await addOwner(userId);
      await runInDurableObject(await agentOf(ownerId), (instance) =>
        instance.runtime.runPromise(
          ContactDetails.use((kept) =>
            kept.set({
              name: "phone",
              value: phone,
              eventId: "event",
              source: "owner_words",
            })
          )
        )
      );
      const leak = `Call ${phone} with ${env.OPERATOR_TOKEN}`;
      scriptModel([{ say: leak }]);
      await callsModel(ownerId, { task, text: leak });

      const stored = JSON.stringify(await storedCallsOf(ownerId));
      const shown = JSON.stringify(await openedCallsOf(ownerId));
      for (const text of [stored, shown]) {
        expect(text).toContain(contactDetailMark);
        expect(text).toContain(redactedMark);
        expect(text).not.toContain(phone);
        expect(text).not.toContain(env.OPERATOR_TOKEN);
      }
    }
  );

  it("of Auto-review has no query of a Web Search", async () => {
    const ownerId = await addOwner(1_337_027);
    await withModel(
      ownerId,
      Reviewer.use((reviewer) =>
        reviewer.reviewPrivateAddition({
          currentTime: "Tuesday 2026-12-29, 14:00",
          ownerMessages: [],
          plannedCall: {
            tool: searchWebToolName,
            input: { query: "flats near the park" },
          },
        })
      ).pipe(Effect.ignore)
    );

    const stored = JSON.stringify(await storedCallsOf(ownerId));
    expect(stored).toContain(removedFromTrace);
    expect(stored).not.toContain("flats near the park");
    expect(marksOfTail(await callOfKind(ownerId, "auto_review"))).toEqual([
      "redacted",
    ]);
  });

  it("of a Browser Task has no goal, no typed value, no URL, and no text of the page", async () => {
    const ownerId = await jobThatPreparesAForm(1_337_026);

    const [call, ...others] = await storedCallsOf(ownerId);

    expect(call?.content).toContain(removedFromTrace);
    const stored = JSON.stringify([call, ...others]);
    for (const text of [
      "Bring the form to its last step",
      "booking.test",
      "Under the Oak",
      "19:00",
    ]) {
      expect(stored).not.toContain(text);
    }
    expect(marksOfTail(await callOfKind(ownerId, "browser_task"))).toContain(
      "redacted"
    );
  });
});

describe("the retention period", slow, () => {
  it("deletes an old model call and its part versions, and arms the alarm for the oldest one", async () => {
    fakeTraceRetention.days = TraceRetentionDaysSchema.make(30);
    const ownerId = await addOwner(1_337_031);
    scriptModel([{ say: "One" }, { say: "Two" }]);
    await callsModel(ownerId, { text: "Old words" });
    await callsModel(ownerId, { text: "New words" });
    await execute(ownerId, [
      `UPDATE model_call_traces SET recorded_at = '${daysAgo(31)}', system_hash = 'old-version' WHERE sequence = 1`,
      `INSERT INTO trace_request_parts (kind, task, hash, content, last_used_at) VALUES ('system', 'compaction', 'old-version', 'x', '${daysAgo(31)}')`,
      "DELETE FROM trace_retention_runs",
    ]);

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );

    const kept = await storedCallsOf(ownerId);
    expect(kept.map(({ content }) => content)).toEqual([
      expect.stringContaining("New words"),
    ]);
    expect(
      await rowsOf(
        ownerId,
        "SELECT content FROM trace_request_parts WHERE kind = 'system' AND task = 'compaction'"
      )
    ).toEqual([{ content: "System text of compaction" }]);
    const expiresAt = DateTime.add(
      DateTime.makeUnsafe(kept[0]?.recorded_at ?? ""),
      { days: 30 }
    );
    expect(await onlyTheRetentionAlarm(ownerId)).toEqual([
      Math.ceil(DateTime.toEpochMillis(expiresAt) / 1000),
    ]);
  });
});

describe("a model call", slow, () => {
  it("gives its answer when its Trace cannot be stored", async () => {
    const ownerId = await addOwner(1_337_041);
    await labRunsOf(ownerId);
    await execute(ownerId, ["DROP TABLE model_call_traces"]);
    scriptModel([{ say: "The summary" }]);

    expect(await callsModel(ownerId, {})).toBe("The summary");
  });

  it("that code stopped is an unfinished run with its request", async () => {
    const ownerId = await addOwner(1_337_042);
    holdModel();
    await withModel(
      ownerId,
      Effect.gen(function* stopsCall() {
        const { generate } = yield* ModelGateway;
        const running = yield* Effect.forkChild(
          generate({
            task: "compaction",
            system: "s",
            messages: [{ role: "user", content: "Long words" }],
            stepLimit: 1,
          })
        );
        yield* Effect.sleep("200 millis");
        yield* Fiber.interrupt(running);
      })
    );

    const call = await waitFor(() => callOfKind(ownerId, "compaction"));
    expect(call.run).toMatchObject({ outcome: "unfinished", eventId: null });
    expect(JSON.stringify(call.request)).toContain("Long words");
    expect(marksOfTail(call)).toEqual([]);
  });
});
