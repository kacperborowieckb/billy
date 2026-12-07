import { describe, expect, it } from "vitest";

import { messageGroups } from "./message-groups.ts";

const textsOf = (groups: ReturnType<typeof messageGroups>) =>
  groups.map((group) =>
    group.map(({ text, forwardedFrom }) =>
      forwardedFrom === undefined
        ? text
        : `forward from ${forwardedFrom}: ${text}`
    )
  );

describe("messageGroups", () => {
  it("joins the forward with the last message in one Burst", () => {
    expect(
      textsOf(
        messageGroups({
          messages: ["zone: Europe/Warsaw", "routine: Gym"],
          burst: false,
          forward: "Ana says: set up gym",
        })
      )
    ).toEqual([
      ["zone: Europe/Warsaw"],
      ["forward from Ana: Ana says: set up gym", "routine: Gym"],
    ]);
  });

  it("sends the forward alone before the first message with --forward-first", () => {
    expect(
      textsOf(
        messageGroups({
          messages: ["zone: Europe/Warsaw", "routine: Gym"],
          burst: false,
          forward: "Ana says: train hard",
          forwardFirst: true,
        })
      )
    ).toEqual([
      ["forward from Ana: Ana says: train hard"],
      ["zone: Europe/Warsaw"],
      ["routine: Gym"],
    ]);
  });

  it("keeps the forward in its own Turn before a Burst with --forward-first", () => {
    expect(
      textsOf(
        messageGroups({
          messages: ["routine: Gym", "routine op: log|Gym|{}"],
          burst: true,
          forward: "Ana says: train hard",
          forwardFirst: true,
        })
      )
    ).toEqual([
      ["forward from Ana: Ana says: train hard"],
      ["routine: Gym", "routine op: log|Gym|{}"],
    ]);
  });
});
