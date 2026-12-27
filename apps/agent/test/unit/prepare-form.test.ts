import { describe, expect, it } from "vitest";

import type { BrowserElement } from "../../src/browser/browser-look.ts";
import { formMessageOf } from "../../src/prepared-form/form-message.ts";
import { prepareForm } from "../../src/prepared-form/prepare-form.ts";
import type { SavedStep } from "../../src/prepared-form/saved-path.ts";

const url = "https://place.test/book";

const field = (
  number: number,
  asksFor: BrowserElement["asksFor"],
  isRequired = false
): BrowserElement => ({
  number,
  kind: "field",
  name: `${asksFor}`,
  states: ["enabled"],
  form: 1,
  ...(asksFor === undefined ? {} : { asksFor }),
  ...(isRequired ? { isRequired } : {}),
});

const submit: BrowserElement = {
  number: 9,
  kind: "button",
  name: "Confirm",
  states: ["enabled"],
  form: 1,
  tapReason: "lasting_effect",
};

const click = (name: string): SavedStep => ({
  _tag: "Click",
  element: { kind: "button", name, occurrence: 0 },
});

const prepare = (
  elements: readonly BrowserElement[],
  path: readonly SavedStep[] = []
) =>
  prepareForm(
    { facts: [{ kind: "what", quote: "Table request" }], submit: 9 },
    {
      look: {
        url,
        title: "",
        text: "Table request",
        parts: ["Table request"],
        settledText: "Table request",
        elements: [...elements, submit],
      },
      errand: {},
      locale: "en-GB",
      today: "2026-12-27",
      path,
      pathOnAddress: path,
      buttonThatNeedsData: undefined,
    }
  );

const bookButton: BrowserElement = {
  number: 9,
  kind: "button",
  name: "Book",
  states: ["enabled"],
  tapReason: "unknown_effect",
};

const prepareBook = (sent: string | undefined) =>
  prepareForm(
    { facts: [{ kind: "what", quote: "Table request" }], submit: 9 },
    {
      look: {
        url,
        title: "",
        text: "Table request",
        parts: ["Table request"],
        settledText: "Table request",
        elements: [bookButton],
      },
      errand: {},
      locale: "en-GB",
      today: "2026-12-27",
      path: [],
      pathOnAddress: [],
      buttonThatNeedsData:
        sent === undefined
          ? undefined
          : { kind: "button", name: sent, occurrence: 0 },
    }
  );

describe(prepareForm, () => {
  it.each([
    ["Book", "Prepared"],
    ["Menu", "Refused"],
    [undefined, "Refused"],
  ])(
    "takes an unknown button as the last one only when its own click needed data: %s",
    (sent, tag) => {
      expect(prepareBook(sent)._tag).toBe(tag);
    }
  );

  it("goes on as a guest when the page also offers to sign in", () => {
    expect(
      prepare([
        field(1, "name", true),
        field(2, "phone", true),
        field(3, "password"),
      ])
    ).toMatchObject({
      _tag: "Prepared",
      form: { details: ["name", "phone"] },
    });
  });

  it.each([
    [
      "the password is required",
      [
        field(1, "name", true),
        field(2, "email", true),
        field(3, "password", true),
      ],
    ],
    [
      "only one detail is required",
      [field(1, "email", true), field(3, "password")],
    ],
    [
      "the page marks no field as required",
      [field(1, "name"), field(2, "email"), field(3, "password")],
    ],
  ])("stops at a login when %s", (_, elements) => {
    expect(prepare(elements)).toStrictEqual({
      _tag: "Stopped",
      reason: "asks_password",
    });
  });

  it("tells the choices that the facts do not show, and that the link lost them", () => {
    const result = prepare(
      [field(1, "email", true)],
      [click("13"), click("2 guests")]
    );

    expect(
      result._tag === "Prepared"
        ? formMessageOf({ _tag: "Prepared", forms: [result.form] })
        : result
    ).toBe(
      [
        "The form at place.test is ready, and nothing is sent yet:",
        "- Table request",
        "",
        `To finish, fill in your email address, and tap "Confirm": ${url}`,
        'On the way I also chose "13" and "2 guests". Check that before you finish.',
        "The link opens the page as it was before my choices, so make them again there.",
      ].join("\n")
    );
  });
});
