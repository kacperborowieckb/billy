import { describe, expect, it } from "vitest";

import { readPageTree } from "../../src/browser/read-page-tree.ts";
import { nodeOf } from "./page-nodes.ts";
import type { NodePlan } from "./page-nodes.ts";

type Attributes = NonNullable<NodePlan["attributes"]>;

const words = (text: string): NodePlan => ({ text });

const part = (
  name: string,
  attributes: Attributes,
  ...children: readonly NodePlan[]
): NodePlan => ({ name, attributes, children });

const button = (text: string, attributes: Attributes = {}) =>
  part("button", { type: "button", ...attributes }, words(text));

const submit = (text: string) => button(text, { type: "submit" });

const link = (text: string, href: string) => part("a", { href }, words(text));

const field = (label: string, attributes: Attributes = {}) =>
  part("input", { "aria-label": label, ...attributes });

const tapReasonIn = (name: string, ...children: readonly NodePlan[]) => {
  const { found } = readPageTree(nodeOf({ name: "body", children }));
  const element = found.find((candidate) => candidate.element.name === name);
  if (element === undefined) {
    throw new Error(`The page has no element with the name ${name}`);
  }
  return element.element.tapReason;
};

const tapReasonOfPost = (name: string) =>
  tapReasonIn(name, part("form", { method: "post" }, submit(name)));

describe("the tap reason of an element", () => {
  it.each(["Accept", "Save my choices", "Potwierdź wybrane"])(
    "looks at the answer %s only in a cookie dialog",
    (name) => {
      const dialog = part(
        "div",
        {},
        part("p", {}, words("We use cookies.")),
        button(name)
      );

      expect(tapReasonIn(name, dialog)).toBeUndefined();
      expect(tapReasonIn(name, button(name))).toBe("unknown_effect");
    }
  );

  it("stops an answer to cookies that also sends a personal form", () => {
    expect(
      tapReasonIn(
        "Accept",
        part(
          "form",
          {},
          part("p", {}, words("We use cookies.")),
          field("Email"),
          submit("Accept")
        )
      )
    ).toBe("sends_form");
  });

  it("stops a button that no word explains, unless it opens a part of the page", () => {
    expect(tapReasonIn("Xyzzy", button("Xyzzy"))).toBe("unknown_effect");
    expect(
      tapReasonIn("Xyzzy", button("Xyzzy", { "aria-expanded": "false" }))
    ).toBeUndefined();
  });

  it("stops a value inside a vote and looks at it in a date list", () => {
    expect(
      tapReasonIn(
        "5",
        part("div", {}, part("p", {}, words("Rate this page")), button("5"))
      )
    ).toBe("unknown_effect");
    expect(
      tapReasonIn(
        "5",
        part("div", {}, part("p", {}, words("January")), button("5"))
      )
    ).toBeUndefined();
  });

  it("stops the button of a form that posts, except a search", () => {
    expect(tapReasonOfPost("Next")).toBe("unknown_effect");
    expect(tapReasonOfPost("Szukaj")).toBeUndefined();
  });

  it("goes on only while the page asks for nothing personal", () => {
    const booking = part("form", {}, field("Email"), field("Your name"));

    expect(tapReasonIn("Dalej", button("Dalej"))).toBeUndefined();
    expect(tapReasonIn("Dalej", button("Dalej"), booking)).toBe("sends_form");
  });

  it("does not count a newsletter form as the form of another button", () => {
    const newsletter = part(
      "form",
      {},
      field("Email", { type: "email" }),
      submit("Subscribe")
    );

    expect(tapReasonIn("Dalej", button("Dalej"), newsletter)).toBeUndefined();
    expect(tapReasonIn("Subscribe", newsletter)).toBe("sends_form");
  });

  it("stops when the visible text sends, also with a harmless label", () => {
    expect(
      tapReasonIn("Close", button("Send order", { "aria-label": "Close" }))
    ).toBe("unknown_effect");
  });

  it("looks at a link with an address, and reads a script link as a button", () => {
    expect(tapReasonIn("Xyzzy", link("Xyzzy", "/xyzzy"))).toBeUndefined();
    expect(tapReasonIn("Xyzzy", link("Xyzzy", "#"))).toBe("unknown_effect");
    expect(
      tapReasonIn("Cancel my booking", link("Cancel my booking", "/c?t=1"))
    ).toBe("unknown_effect");
  });

  it("stops free text, and looks at a search or a filter", () => {
    expect(
      tapReasonIn("Notes", part("textarea", { "aria-label": "Notes" }))
    ).toBe("writes_text");
    expect(
      tapReasonIn("Search", field("Search", { type: "search" }))
    ).toBeUndefined();
    expect(tapReasonIn("City", field("City"), field("Email"))).toBeUndefined();
  });
});
