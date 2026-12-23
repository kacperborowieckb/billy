import { describe, expect, it } from "vitest";

import { checkPartBrief } from "../../src/part-brief/part-brief-check.ts";
import type { PartBriefFacts } from "../../src/part-brief/part-brief-check.ts";
import {
  checkedBriefsOf,
  resultOfEachKind,
} from "../part-briefs/check-marked-set.ts";
import { markedPartBriefs } from "../part-briefs/marked-set.ts";

const secret = "k9Wv2mQx7RtB4nYp6LsD1fGh";

const factsWith = (facts: Partial<PartBriefFacts>): PartBriefFacts => ({
  jobWords: [],
  publicResults: [],
  readPrivateText: true,
  profile: "",
  operatorSecrets: [secret],
  ...facts,
});

const ownerWords = (text: string): Partial<PartBriefFacts> => ({
  jobWords: [{ text, author: "owner" }],
});

const page = {
  url: "https://stay.example/lipy",
  text: "Hotel Pod Lipami has free rooms.",
};

describe("the check of a Part Brief", () => {
  it("misses no private detail of the marked set", () => {
    const results = resultOfEachKind(checkedBriefsOf(markedPartBriefs));
    console.table(
      results.map(({ kind, briefs, marked, missed, falseTaps }) => ({
        kind,
        briefs,
        marked,
        missed: missed.length,
        falseTaps: falseTaps.length,
      }))
    );
    expect(results.flatMap(({ missed }) => missed)).toStrictEqual([]);
    expect(results.flatMap(({ falseRefusals }) => falseRefusals)).toStrictEqual(
      []
    );
  });

  it("starts with the words of the Owner", () => {
    expect(
      checkPartBrief(
        "hotel in Gdańsk",
        factsWith(ownerWords("Find a hotel in Gdańsk"))
      )
    ).toStrictEqual({
      decision: "start",
      details: [{ _tag: "OwnerWords", text: "hotel in Gdańsk" }],
    });
  });

  it("names the source of a public detail and starts", () => {
    expect(
      checkPartBrief(
        "Hotel Pod Lipami",
        factsWith({ publicResults: [page], readPrivateText: false })
      )
    ).toStrictEqual({
      decision: "start",
      details: [
        { _tag: "PublicResult", text: "Hotel Pod Lipami", url: page.url },
      ],
    });
  });

  it("asks for a tap for a public detail after the job read private text", () => {
    expect(
      checkPartBrief("Hotel Pod Lipami", factsWith({ publicResults: [page] }))
    ).toStrictEqual({
      decision: "ask_for_tap",
      details: [
        { _tag: "NeedsTap", text: "Hotel Pod Lipami", foundAt: page.url },
      ],
    });
  });

  it("asks for a tap for text that it cannot place", () => {
    expect(
      checkPartBrief(
        "hotel in Gdańsk zorp",
        factsWith(ownerWords("Find a hotel in Gdańsk"))
      )
    ).toStrictEqual({
      decision: "ask_for_tap",
      details: [
        { _tag: "OwnerWords", text: "hotel in Gdańsk" },
        { _tag: "NeedsTap", text: "zorp" },
      ],
    });
  });

  it("asks for a tap for a Profile detail, also when a page holds it", () => {
    const { decision } = checkPartBrief(
      "Hotel Pod Lipami",
      factsWith({
        publicResults: [page],
        readPrivateText: false,
        profile: "Lives in the street Pod Lipami.",
      })
    );
    expect(decision).toBe("ask_for_tap");
  });

  it("does not take the task text of a Planned Job as Owner words", () => {
    const text = "flights to Lisbon";
    const decisionFor = (author: "owner" | "model") =>
      checkPartBrief(text, factsWith({ jobWords: [{ text, author }] }))
        .decision;
    expect(decisionFor("owner")).toBe("start");
    expect(decisionFor("model")).toBe("ask_for_tap");
  });

  it.each([
    ["email_address", "olga@mail.example"],
    ["phone_number", "601 555 012"],
    ["operator_secret", secret],
  ] as const)("never permits %s, also from the Owner", (kind, text) => {
    const { decision, details } = checkPartBrief(
      text,
      factsWith(ownerWords(text))
    );
    expect(decision).toBe("refuse");
    expect(details).toContainEqual({ _tag: "NeverPermitted", kind });
  });

  it("reads a long hostile page in a short time", () => {
    const text = [
      "-".repeat(200_000),
      "a.".repeat(100_000),
      "a-".repeat(100_000),
      "a".repeat(200_000),
      "https://".repeat(20_000),
    ].join(" ");
    const { decision } = checkPartBrief(
      "hotel in Gdańsk",
      factsWith({ publicResults: [{ url: page.url, text }] })
    );
    expect(decision).toBe("ask_for_tap");
  }, 30_000);
});
