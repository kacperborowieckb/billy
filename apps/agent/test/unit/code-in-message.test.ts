import { describe, expect, it } from "vitest";

import { codeInMessage } from "../../src/form-send/code-in-message.ts";

const readOf = (text: string) => {
  const found = codeInMessage(text);
  if (found === undefined) {
    return "nothing";
  }
  return found._tag === "Unclear"
    ? { unclear: found.textWith("[x]") }
    : { code: found.code, isAlone: found.isAlone, rest: found.textWith("[x]") };
};

describe(codeInMessage, () => {
  it.each([
    ["482-913", "482913"],
    ["4 8 2 9 1 3", "482913"],
    ["the code is 482913, thanks!", "482913"],
    ["G-482913", "482913"],
    ["AB12CD", "AB12CD"],
    ["XKQPRT", "XKQPRT"],
    ["code482913", "482913"],
    ["A3K-482", "A3K-482"],
    ["482,913", "482913"],
  ])("finds the code that is alone in %j", (text, code) => {
    expect(readOf(text)).toMatchObject({ code, isAlone: true });
  });

  it.each([
    [
      "Mam kod 482913 i zapisz mnie na jutro na 18:30",
      "482913",
      "Mam kod [x] i zapisz mnie na jutro na 18:30",
    ],
    [
      "Booking.test: 482913 is your confirmation code. Do not share it",
      "482913",
      "Booking.test: [x] is your confirmation code. Do not share it",
    ],
  ])("finds the code beside other words in %j", (text, code, rest) => {
    expect(readOf(text)).toEqual({ code, isAlone: false, rest });
  });

  it.each([
    ["Is 482913 the bus or 737373?", "Is [x] the bus or [x]?"],
    ["I see 482913 on the page", "I see [x] on the page"],
    ["My postal code is 60123", "My postal code is [x]"],
  ])("leaves out a number that can be the code in %j", (text, unclear) => {
    expect(readOf(text)).toEqual({ unclear });
  });

  it.each([
    "STOP",
    "Remind me at 18:30 to buy 12 eggs for 40 zł",
    "Book it for 12.01.2027 at 19:00",
    "My number is +48 600 100 200",
    "Look at https://booking.test/details?id=482913",
    "Set a timer for 30min",
  ])("finds nothing in %j", (text) => {
    expect(readOf(text)).toBe("nothing");
  });
});
