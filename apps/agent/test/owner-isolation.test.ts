import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Journal } from "../src/journal/journal.ts";
import { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { Profile } from "../src/profile/profile.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { resetFakes } from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const readEverything = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        Effect.all({
          events: Inbox.pipe(Effect.flatMap((inbox) => inbox.pending)),
          journal: Journal.pipe(Effect.flatMap((journal) => journal.read)),
          traces: TurnTraces.pipe(
            Effect.flatMap((traces) => traces.readReplies)
          ),
          usage: UsageLedger.pipe(Effect.flatMap((ledger) => ledger.read)),
        })
      )
  );

const searchNotesOf = async (ownerId: string, query: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        Notes.pipe(Effect.flatMap((notes) => notes.search({ query, limit: 5 })))
      )
  );

const profileOf = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        Profile.pipe(Effect.flatMap((profile) => profile.read))
      )
  );

beforeEach(() => {
  resetFakes();
});

describe("Owner isolation", () => {
  it("keeps the messages, Journal, Traces, and Usage of each Owner apart", async () => {
    const first = await addOwner(100_297);
    const second = await addOwner(100_298);

    await telegramWebhook(
      textUpdate({ fromUserId: 100_297, text: "alpha-only-message" })
    );
    await telegramWebhook(
      textUpdate({ fromUserId: 100_298, text: "bravo-only-message" })
    );
    await vi.waitFor(
      async () => {
        const firstNow = await readEverything(first);
        const secondNow = await readEverything(second);
        expect(firstNow.traces).toHaveLength(1);
        expect(secondNow.traces).toHaveLength(1);
      },
      { timeout: 10_000 }
    );

    const firstData = await readEverything(first);
    const secondData = await readEverything(second);

    expect(JSON.stringify(firstData)).not.toContain("bravo-only-message");
    expect(JSON.stringify(secondData)).not.toContain("alpha-only-message");
    for (const [ownerId, data] of [
      [first, firstData],
      [second, secondData],
    ] as const) {
      expect(data.journal.every((entry) => entry.ownerId === ownerId)).toBe(
        true
      );
      expect(data.traces.every((entry) => entry.ownerId === ownerId)).toBe(
        true
      );
      expect(data.usage.every((row) => row.ownerId === ownerId)).toBe(true);
      expect(data.usage).toHaveLength(1);
    }
  });

  it("never returns the Notes of one Owner in the search of another Owner", async () => {
    const first = await addOwner(100_299);
    const second = await addOwner(100_300);
    const source = {
      eventId: "isolation-event",
      channel: "telegram",
      conversationId: "100299",
      channelMessageId: "1",
      trustLevel: "owner",
    } as const;
    await runInDurableObject(
      await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(first)),
      (instance) =>
        instance.runtime.runPromise(
          Notes.pipe(
            Effect.flatMap((notes) =>
              notes.capture({ text: "alpha-secret-plan", source })
            )
          )
        )
    );

    const ofFirst = await searchNotesOf(first, "alpha-secret-plan");
    const ofSecond = await searchNotesOf(second, "alpha-secret-plan");

    expect(ofFirst.map((note) => note.text)).toEqual(["alpha-secret-plan"]);
    expect(ofSecond).toEqual([]);
  });

  it("never shows the Profile of one Owner to another Owner", async () => {
    const first = await addOwner(100_301);
    const second = await addOwner(100_302);
    await runInDurableObject(
      await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(first)),
      (instance) =>
        instance.runtime.runPromise(
          Profile.pipe(
            Effect.flatMap((profile) =>
              profile.add({
                kind: "fact",
                source: "owner",
                text: "alpha-secret-diet",
                eventId: "isolation-profile-event",
                limits: { characters: 100, learnedStyleRules: 5 },
              })
            )
          )
        )
    );
    const profileOfFirst = await profileOf(first);
    const profileOfSecond = await profileOf(second);
    expect(profileOfFirst.map((entry) => entry.text)).toEqual([
      "alpha-secret-diet",
    ]);
    expect(profileOfSecond).toEqual([]);

    await telegramWebhook(textUpdate({ fromUserId: 100_302, text: "hello" }));
    await vi.waitFor(
      async () => {
        const secondNow = await readEverything(second);
        expect(secondNow.traces).toHaveLength(1);
      },
      { timeout: 10_000 }
    );
    const secondData = await readEverything(second);
    expect(JSON.stringify(secondData)).not.toContain("alpha-secret-diet");
  });
});
