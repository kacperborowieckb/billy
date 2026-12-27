import { describe, expect, it } from "vitest";

import type {
  BrowserElement,
  BrowserLook,
} from "../../src/browser/browser-look.ts";
import { codeStepOn } from "../../src/form-send/code-page.ts";
import type { PreparedForm } from "../../src/prepared-form/prepared-form.ts";

type Shown = Pick<BrowserElement, "kind" | "name"> &
  Partial<Pick<BrowserElement, "asksFor" | "form">>;

const lookOf = (
  text: string,
  shown: readonly Shown[],
  url = "https://booking.test/code"
) =>
  ({
    url,
    title: "Your booking",
    text,
    elements: shown.map((element, index) => ({
      ...element,
      number: index + 1,
      states: ["enabled"],
    })),
  }) as unknown as BrowserLook;

const nameField: Shown = { kind: "field", name: "Full name" };

const book: Shown = { kind: "button", name: "Confirm booking" };

const form = {
  host: "booking.test",
  url: "https://booking.test/details",
  submit: { ...book, occurrence: 0 },
  detailFields: [{ detail: "name", field: { ...nameField, occurrence: 0 } }],
} as unknown as PreparedForm;

const before = lookOf("Date: 5 January", [nameField, book]);

const codeField: Shown = {
  kind: "field",
  name: "Code from the SMS",
  asksFor: "code",
};

const confirm: Shown = { kind: "button", name: "Confirm the code" };

const sentText = "We sent you a code by SMS. Enter it to finish.";

describe(codeStepOn, () => {
  it("finds the one field and the one button of a code page", () => {
    const look = lookOf(sentText, [
      codeField,
      confirm,
      { kind: "button", name: "Send a new code" },
    ]);
    expect(codeStepOn(look, before, form)).toMatchObject({
      _tag: "CodePage",
      field: { name: "Code from the SMS" },
      submit: { name: "Confirm the code" },
    });
  });

  it.each([
    "Enter the code to sign in to your account.",
    "Wpisz kod, aby się zalogować.",
    "Log in with a code.",
    "Create your account with the code.",
    "We sent you a code. Create a free account.",
    "We sent a code to log into the site.",
    "Code sent. You will be signed in.",
    "Zarejestruj się kodem.",
  ])("stops at a code that signs in: %s", (text) => {
    expect(
      codeStepOn(lookOf(text, [codeField, confirm]), before, form)
    ).toEqual({ _tag: "CodeNotEntered", why: "signs_in" });
  });

  it.each(["Create account", "Sign up", "Zarejestruj się", "Registrieren"])(
    "stops at a code that the button uses for an account: %s",
    (name) => {
      const look = lookOf(sentText, [codeField, { kind: "button", name }]);
      expect(codeStepOn(look, before, form)).toEqual({
        _tag: "CodeNotEntered",
        why: "signs_in",
      });
    }
  );

  it("stops at a page that also asks for a password", () => {
    const look = lookOf(sentText, [
      codeField,
      confirm,
      { kind: "field", name: "Secret", asksFor: "password" },
    ]);
    expect(codeStepOn(look, before, form)).toEqual({
      _tag: "CodeNotEntered",
      why: "signs_in",
    });
  });

  it.each<[string, BrowserLook]>([
    [
      "another host",
      lookOf(sentText, [codeField, confirm], "https://other.test/code"),
    ],
    [
      "a card number",
      lookOf(sentText, [
        codeField,
        confirm,
        { kind: "field", name: "Card", asksFor: "payment" },
      ]),
    ],
    [
      "the last button beside the form, which can send it again",
      lookOf(sentText, [
        nameField,
        { ...codeField, form: 1 },
        { ...book, form: 1 },
      ]),
    ],
    ["no button", lookOf(sentText, [codeField])],
  ])("does not enter a code with %s", (_, look) => {
    expect(codeStepOn(look, before, form)).toEqual({
      _tag: "CodeNotEntered",
      why: "cannot_enter",
    });
  });
});
