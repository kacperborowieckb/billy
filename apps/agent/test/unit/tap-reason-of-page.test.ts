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

const linkWithNoAddress = (name: string) =>
  part("span", { role: "link" }, words(name));

const tapReasonOfPost = (name: string) =>
  tapReasonIn(name, part("form", { method: "post" }, submit(name)));

describe("the tap reason of an element", () => {
  it.each([
    ["Accept", "unknown_effect"],
    ["Save my choices", "lasting_effect"],
    ["Potwierdź wybrane", "lasting_effect"],
  ] as const)(
    "looks at the answer %s only in a cookie dialog",
    (name, reason) => {
      const dialog = part(
        "div",
        {},
        part("p", {}, words("We use cookies.")),
        button(name)
      );

      expect(tapReasonIn(name, dialog)).toBeUndefined();
      expect(tapReasonIn(name, button(name))).toBe(reason);
    }
  );

  it.each([
    ["Agree and pay", "lasting_effect"],
    ["Akceptuję i zamawiam", "lasting_effect"],
    ["Zustimmen und kostenpflichtig buchen", "lasting_effect"],
    ["Accept offer", "lasting_effect"],
    ["Accept", "unknown_effect"],
    ["Save settings", "lasting_effect"],
  ] as const)(
    "stops %s on a small page that speaks of cookies elsewhere",
    (name, reason) => {
      const offer = part(
        "div",
        {},
        part("h1", {}, words("Your booking")),
        button(name)
      );
      const footer = part("footer", {}, link("Cookies", "/cookies"));
      const banner = part(
        "div",
        {},
        part("p", {}, words("We use cookies.")),
        button("OK")
      );

      expect(tapReasonIn(name, part("div", {}, offer, footer))).toBe(reason);
      expect(tapReasonIn(name, part("div", {}, offer, banner))).toBe(reason);
    }
  );

  it.each([
    "Umów wizytę dzisiaj",
    "Book today",
    "Get my free quote today",
    "Get help now",
    "Hilfe anfordern",
    "Schedule a Zoom meeting",
    "Accept privacy policy and continue",
    "Akceptuję politykę prywatności i wysyłam",
    "Datenschutz akzeptieren und weiter",
    "Get back to me",
  ])("stops %s beside personal fields, with and without a form", (name) => {
    const fields = [field("Email"), field("Imię"), button(name)];

    expect(tapReasonIn(name, part("form", {}, ...fields))).toBe("sends_form");
    expect(tapReasonIn(name, ...fields)).toBe("sends_form");
  });

  it.each(["Wstecz", "Close", "Next month"])(
    "looks at %s beside personal fields",
    (name) => {
      expect(
        tapReasonIn(name, part("form", {}, field("Email"), button(name)))
      ).toBeUndefined();
    }
  );

  it.each([
    part("button", { "aria-label": "Close" }, words("×")),
    button("Zamknij"),
    link("Akceptuję", "#"),
    words("Read more in our policy."),
  ])("stops an answer to an offer beside a cookie bar with %j", (control) => {
    const bar = part(
      "div",
      {},
      part("p", {}, words("We use cookies.")),
      control
    );
    const offer = part(
      "main",
      {},
      part("h1", {}, words("Quote 1042")),
      button("Accept")
    );

    expect(tapReasonIn("Accept", part("div", {}, offer, bar))).toBe(
      "unknown_effect"
    );
    expect(
      tapReasonIn(
        "Accept",
        part(
          "div",
          {},
          part("h1", {}, words("Quote 1042")),
          part("div", {}, button("Accept")),
          bar
        )
      )
    ).toBe("unknown_effect");
  });

  it("looks at the answer of a banner with a title, a text, and its buttons", () => {
    const banner = part(
      "div",
      {},
      part("h2", {}, words("Twoja prywatność")),
      part("p", {}, words("Używamy plików cookies.")),
      part("div", {}, button("Akceptuję"), button("Odrzuć"))
    );

    expect(tapReasonIn("Akceptuję", part("div", {}, banner))).toBeUndefined();
  });

  it.each(["Termin absagen", "Zrezygnuj z wizyty"])(
    "stops the link %s with and without personal fields on the page",
    (name) => {
      expect(tapReasonIn(name, link(name, "/x"))).toBe("lasting_effect");
      expect(tapReasonIn(name, link(name, "/x"), field("Email"))).toBe(
        "sends_form"
      );
    }
  );

  it("looks at each answer of a dialog about cookies that has more than one", () => {
    const text = part("p", {}, words("Cookies you can turn off."));
    const dialog = part(
      "div",
      { role: "dialog" },
      part("div", {}, text, button("Akceptuj")),
      part("div", {}, button("Potwierdź swoje ustawienia"))
    );

    expect(tapReasonIn("Akceptuj", dialog)).toBeUndefined();
    expect(tapReasonIn("Potwierdź swoje ustawienia", dialog)).toBeUndefined();
  });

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
    ).toBe("lasting_effect");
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
    ).toBe("lasting_effect");
  });

  it.each(["Rezerwuj", "Book now", "Kostenpflichtig buchen"])(
    "stops the button %s also on a page that asks for nothing personal",
    (name) => {
      expect(tapReasonIn(name, button(name))).toBe("unknown_effect");
      expect(tapReasonIn(name, link(name, "/book"))).toBeUndefined();
    }
  );

  it("reads a link with no address as a button", () => {
    expect(tapReasonIn("Wyślij", linkWithNoAddress("Wyślij"))).toBe(
      "lasting_effect"
    );
    expect(tapReasonIn("Szukaj", linkWithNoAddress("Szukaj"))).toBeUndefined();
  });

  it("looks at a link with an address, and reads a script link as a button", () => {
    expect(tapReasonIn("Xyzzy", link("Xyzzy", "/xyzzy"))).toBeUndefined();
    expect(tapReasonIn("Xyzzy", link("Xyzzy", "#"))).toBe("unknown_effect");
    expect(
      tapReasonIn("Cancel my booking", link("Cancel my booking", "/c?t=1"))
    ).toBe("lasting_effect");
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
