import { describe, expect, it } from "vitest";

import {
  isHtmlOfPlainText,
  isPlainAddress,
  isShownInFull,
  isShownInOneLine,
  withoutAddresses,
} from "../../src/mcp/mcp-mail-text.ts";

const zeroWidthSpace = "\u{200B}";
const zeroWidthNonJoiner = "\u{200C}";
const rightToLeftOverride = "\u{202E}";
const tagLetter = "\u{E0041}";

describe("a mail address on a card", () => {
  it.each(["ana@example.com", "a.b+trip@mail.example.co.uk"])(
    "accepts %s",
    (address) => {
      expect(isPlainAddress(address)).toBe(true);
    }
  );

  it.each([
    "Ana <ana@example.com>",
    "ana@example.com, ben@example.com",
    "ana@example.com\nBcc: ben@example.com",
    "аna@example.com",
    `ana${zeroWidthSpace}@example.com`,
    "ana@example",
    "",
  ])("refuses %j", (address) => {
    expect(isPlainAddress(address)).toBe(false);
  });

  it("removes excluded and repeated addresses in any letter case", () => {
    expect(
      withoutAddresses(
        ["Pat@example.com", "ana@example.com", "ANA@example.com"],
        ["pat@EXAMPLE.com"]
      )
    ).toEqual(["ana@example.com"]);
  });
});

describe("the text of a mail on a card", () => {
  it.each([
    "Hi Ana,\n\n\tFriday works.",
    "Zażółć gęślą jaźń",
    "See you 👩‍👩‍👧 ❤️ 🇵🇹",
    `می${zeroWidthNonJoiner}خواهم`,
  ])("shows %j in full", (text) => {
    expect(isShownInFull(text)).toBe(true);
  });

  it.each([
    `Hi${zeroWidthSpace}Ana`,
    `Hi${zeroWidthNonJoiner}Ana`,
    `Pay ${rightToLeftOverride}001`,
    `Hi${tagLetter}`,
    "Hi\u0007",
  ])("does not show %j in full", (text) => {
    expect(isShownInFull(text)).toBe(false);
  });

  it("refuses a subject with a second line", () => {
    expect(isShownInOneLine("Friday")).toBe(true);
    expect(isShownInOneLine("Friday\nBcc: ben@example.com")).toBe(false);
  });
});

describe("the HTML that Gmail saves for a plain draft", () => {
  it.each([
    ['<div dir="ltr">hi, billy wrote this</div>\r\n', "hi, billy wrote this"],
    [
      '<div dir="ltr"><div>Hi Ana,</div><div><br></div><div>Tom &amp; I&#39;ll&nbsp;call.</div></div>',
      "Hi Ana,\n\nTom & I'll call.",
    ],
  ])("is plain text: %j", (html, text) => {
    expect(isHtmlOfPlainText(html, text)).toBe(true);
  });

  it.each([
    ["a link", '<div>Look <a href="https://example.net">here</a></div>'],
    ["an image", '<div>Look here<img src="https://example.net/a.png"></div>'],
    ["a style", '<div style="display:none">Look here</div>'],
    ["a comment", "<div>Look here<!-- more --></div>"],
    ["other text", "<div>Look there</div>"],
    ["an unknown entity", "<div>Look here&copy;</div>"],
    ["more text", "<div>Look here</div><div>and there</div>"],
  ])("is not plain text with %s", (_, html) => {
    expect(isHtmlOfPlainText(html, "Look here")).toBe(false);
  });
});
