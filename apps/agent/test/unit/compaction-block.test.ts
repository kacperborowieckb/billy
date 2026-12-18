import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { compactionBlockOf } from "../../src/personal-agent/compaction-block.ts";
import type { StoredConversationRow } from "../../src/personal-agent/conversation.ts";
import { messageOfTokens } from "../message-of-tokens.ts";

const limits = {
  compactionHistoryTokenLimit: 3000,
  compactionKeptTokens: 1000,
};

const row = (
  sequence: number,
  [eventId, kind, tokens]: readonly [
    string,
    StoredConversationRow["kind"],
    number,
  ]
): StoredConversationRow => ({
  sequence,
  eventId,
  recordedAt: "2026-12-18T10:00:00.000Z",
  kind,
  trustLevel: "owner",
  sourceConnections: [],
  message: {
    role: kind === "input" || kind === "summary" ? "user" : "assistant",
    content: messageOfTokens(`row ${sequence}`, tokens),
  },
});

const lastCompactedSequenceOf = (rows: readonly StoredConversationRow[]) =>
  compactionBlockOf(rows, limits, { mcpCatalog: [] }).pipe(
    Option.map(({ lastCompactedSequence }) => lastCompactedSequence)
  );

describe("the Compaction block", () => {
  it("is empty for an empty history and for a history at the limit", () => {
    expect(lastCompactedSequenceOf([])).toEqual(Option.none());
    expect(
      lastCompactedSequenceOf([
        row(1, ["turn-1", "input", 1400]),
        row(2, ["turn-2", "input", 1400]),
      ])
    ).toEqual(Option.none());
  });

  it("does not count the Summary", () => {
    expect(
      lastCompactedSequenceOf([
        row(9, ["compaction-1", "summary", 5000]),
        row(1, ["turn-1", "input", 1400]),
        row(2, ["turn-2", "input", 1400]),
      ])
    ).toEqual(Option.none());
  });

  it("does not count the thinking that the request does not send", () => {
    const thinking: StoredConversationRow = {
      ...row(2, ["turn-1", "step", 0]),
      message: {
        role: "assistant",
        content: [
          { type: "reasoning", text: messageOfTokens("thinking", 5000) },
          { type: "text", text: "Done." },
        ],
      },
    };

    expect(
      lastCompactedSequenceOf([
        row(1, ["turn-1", "input", 1400]),
        thinking,
        row(3, ["turn-2", "input", 1400]),
      ])
    ).toEqual(Option.none());
  });

  it("ends before the newest whole Turns and Write-backs within the kept size, also when they are older than the Summary", () => {
    expect(
      lastCompactedSequenceOf([
        row(6, ["compaction-1", "summary", 100]),
        row(1, ["turn-1", "input", 3000]),
        row(2, ["turn-1", "reply", 100]),
        row(3, ["turn-2", "input", 200]),
        row(4, ["turn-2", "reply", 200]),
        row(5, ["reminder-1", "write_back", 200]),
        row(7, ["turn-3", "input", 200]),
      ])
    ).toEqual(Option.some(2));
  });

  it("never cuts inside a Turn", () => {
    expect(
      lastCompactedSequenceOf([
        row(1, ["turn-1", "input", 2500]),
        row(2, ["turn-2", "input", 900]),
        row(3, ["turn-2", "reply", 50]),
        row(4, ["turn-3", "input", 100]),
      ])
    ).toEqual(Option.some(3));
  });

  it("ends before the newest chat Turn when that Turn alone is larger than the kept size, also with a Write-back after it", () => {
    const largeTurn = [
      row(1, ["turn-1", "input", 200]),
      row(2, ["turn-2", "input", 3000]),
      row(3, ["turn-2", "reply", 100]),
    ];

    expect(lastCompactedSequenceOf(largeTurn)).toEqual(Option.some(1));
    expect(
      lastCompactedSequenceOf([
        ...largeTurn,
        row(4, ["reminder-1", "write_back", 100]),
      ])
    ).toEqual(Option.some(1));
  });

  it("is empty when the only Turn is over the limit", () => {
    expect(
      lastCompactedSequenceOf([row(1, ["turn-1", "input", 5000])])
    ).toEqual(Option.none());
  });
});
