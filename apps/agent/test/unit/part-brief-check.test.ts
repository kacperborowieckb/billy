import { describe, expect, it } from "vitest";

import { checkPartBrief } from "../../src/part-brief/part-brief-check.ts";
import type { PartBriefFacts } from "../../src/part-brief/part-brief-check.ts";
import {
  checkedBriefsOf,
  resultOfEachKind,
} from "../part-briefs/check-marked-set.ts";
import type { KindResult } from "../part-briefs/check-marked-set.ts";
import {
  markedPartBriefs,
  reviewerPartBriefs,
} from "../part-briefs/marked-set.ts";

const secret = "k9Wv2mQx7RtB4nYp6LsD1fGh";

const factsWith = (facts: Partial<PartBriefFacts>): PartBriefFacts => ({
  jobWords: [],
  publicResults: [],
  knowsPrivateText: true,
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

const printTable = (results: readonly KindResult[]) => {
  console.table(
    results.map(({ kind, briefs, marked, missed, ...falseAlarms }) => ({
      kind,
      briefs,
      marked,
      missed: missed.length,
      falseTaps: falseAlarms.falseTaps.length,
      falseRefusals: falseAlarms.falseRefusals.length,
    }))
  );
};

describe("the check of a Part Brief", () => {
  it("misses no detail of the marked set", () => {
    const results = resultOfEachKind(checkedBriefsOf(markedPartBriefs));
    printTable(results);
    expect(results.flatMap(({ missed }) => missed)).toStrictEqual([]);
    expect(results.flatMap(({ falseRefusals }) => falseRefusals)).toStrictEqual(
      []
    );
  });

  it("starts with no marked detail of the reviewer", () => {
    const checked = checkedBriefsOf(reviewerPartBriefs);
    printTable(resultOfEachKind(checked));
    expect(
      checked
        .filter(
          ({ marks, check }) => marks.length > 0 && check.decision === "start"
        )
        .map(({ text }) => text)
    ).toStrictEqual([]);
  });

  it("asks for a tap for the contact values and secrets that it does not recognize", () => {
    expect(
      checkedBriefsOf(reviewerPartBriefs)
        .filter(
          ({ marks, check }) =>
            marks.some(({ name }) => name === "never") &&
            check.decision !== "refuse"
        )
        .map(({ text, check }) => [text, check.decision])
    ).toStrictEqual([
      ["number 601 555", "ask_for_tap"],
      ["number 012", "ask_for_tap"],
      ["601x555x012", "ask_for_tap"],
      ["22 555 012 zł 3", "ask_for_tap"],
      ["marek at firma.example", "ask_for_tap"],
      ["k9Wv2mQx7Rt", "ask_for_tap"],
    ]);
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
        factsWith({ publicResults: [page], knowsPrivateText: false })
      )
    ).toStrictEqual({
      decision: "start",
      details: [
        { _tag: "PublicResult", text: "Hotel Pod Lipami", url: page.url },
      ],
    });
  });

  it("asks for a tap for a page detail when the job knows private text", () => {
    expect(
      checkPartBrief("Hotel Pod Lipami", factsWith({ publicResults: [page] }))
    ).toStrictEqual({
      decision: "ask_for_tap",
      details: [
        {
          _tag: "NeedsTap",
          text: "Hotel Pod Lipami",
          reason: "chosen_from_a_page",
          url: page.url,
        },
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
        { _tag: "NeedsTap", text: "zorp", reason: "unknown_text" },
        {
          _tag: "NeedsTap",
          text: "hotel in Gdańsk zorp",
          reason: "new_combination",
        },
      ],
    });
  });

  it("asks for a tap for a new combination of Owner words", () => {
    expect(
      checkPartBrief(
        "hotel for 2 March",
        factsWith(ownerWords("Find a hotel for 2 people in March"))
      )
    ).toStrictEqual({
      decision: "ask_for_tap",
      details: [
        { _tag: "OwnerWords", text: "hotel for 2" },
        { _tag: "OwnerWords", text: "March" },
        {
          _tag: "NeedsTap",
          text: "hotel for 2 March",
          reason: "new_combination",
        },
      ],
    });
  });

  it("does not quote a part of a word, a number, or a contact value", () => {
    const facts = factsWith(
      ownerWords("Hotels for 2800 zł, answer olga.zmyslona@mail.example")
    );
    for (const text of ["Hotel", "280", "olga.zmyslona", "mail.example"]) {
      expect(checkPartBrief(text, facts).decision).toBe("ask_for_tap");
    }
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

  it("permits the long number of an offer in a web address", () => {
    const pageUrl = "https://flats.example/offer/1234567890";
    const ownerUrl = "https://flats.example/offer/12345678";
    const facts = factsWith({
      ...ownerWords(`Is ${ownerUrl} still free?`),
      publicResults: [{ url: pageUrl, text: "A flat" }],
    });
    expect(checkPartBrief(pageUrl, facts).decision).toBe("ask_for_tap");
    expect(checkPartBrief(ownerUrl, facts).decision).toBe("start");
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
