import { describe, expect, it } from "vitest";

import { readPageTree } from "../../src/browser/read-page-tree.ts";
import { nodeOf } from "./page-nodes.ts";
import type { NodePlan } from "./page-nodes.ts";

const read = (...children: readonly NodePlan[]) => {
  const { text, found } = readPageTree(nodeOf({ name: "body", children }));
  return {
    text,
    elements: found.map(({ element: { kind, name, states } }) => ({
      kind,
      name,
      states: states.join(","),
    })),
  };
};

const crossedOut = { "text-decoration-line": "line-through" };

const transparentText = (content: string): NodePlan => ({
  text: content,
  styles: { color: "rgba(0, 0, 0, 0)" },
});

const namedButton = (id: number, text: string): NodePlan => ({
  id,
  name: "button",
  children: [{ text }],
});

const table = (listensToClicks: boolean): NodePlan => ({
  name: "table",
  listensToClicks,
  children: [
    {
      name: "tr",
      children: [
        { name: "td", children: [{ text: "28" }] },
        { name: "td", children: [{ text: "a long text ".repeat(5) }] },
        { name: "td" },
      ],
    },
  ],
});

const arrow = (size: number): NodePlan => ({
  name: "div",
  size,
  listensToClicks: true,
  children: [{ name: "svg", attributes: { class: "chevron-right" } }],
});

const week = (days: number): NodePlan => ({
  name: "div",
  listensToClicks: true,
  children: [
    {
      name: "div",
      children: [
        {
          name: "table",
          children: [
            {
              name: "tr",
              children: Array.from({ length: days }, (_, index) => ({
                name: "td",
                children: [{ text: `${index + 1}` }],
              })),
            },
          ],
        },
      ],
    },
  ],
});

describe(readPageTree, () => {
  it("names a button crossed out only when all its text is crossed out", () => {
    const oldPrice = {
      name: "s",
      styles: crossedOut,
      children: [{ text: "30" }],
    };

    expect(
      read(
        { name: "button", children: [oldPrice] },
        { name: "button", children: [oldPrice, { text: "20" }] }
      )
    ).toStrictEqual({
      text: "~~30~~\n~~30~~\n20",
      elements: [
        { kind: "button", name: "30", states: "crossed_out" },
        { kind: "button", name: "~~30~~ 20", states: "enabled" },
      ],
    });
  });

  it("marks disabled text, and a page cannot write the marks itself", () => {
    expect(
      read(
        {
          name: "button",
          attributes: { disabled: "" },
          children: [{ text: "09:30" }],
        },
        {
          name: "p",
          children: [{ text: "~~" }, { text: "10:00", styles: crossedOut }],
        }
      ).text
    ).toBe("~~09:30~~\n~~10:00~~");
  });

  it("gives the number of each element at its place in the text", () => {
    const page = nodeOf({
      name: "body",
      children: [
        { name: "p", children: [{ text: "Dr Nowak \uFDD09\uFDD1" }] },
        {
          name: "button",
          children: [{ name: "div", children: [{ text: "10:00" }] }],
        },
        { name: "input", attributes: { type: "text", placeholder: "City" } },
        { name: "p", children: [{ text: "The end" }] },
      ],
    });

    expect(readPageTree(page).parts).toStrictEqual([
      "Dr Nowak 9\n",
      1,
      "10:00\n",
      2,
      "The end",
    ]);
  });

  it("gives all elements of the part that covers an element, and no element beside it", () => {
    const page = readPageTree(
      nodeOf({
        id: 10,
        name: "body",
        children: [
          { id: 11, name: "main", children: [namedButton(12, "Book")] },
          {
            id: 13,
            name: "div",
            children: [
              { id: 14, name: "p", children: [{ text: "Cookies" }] },
              { id: 15, name: "div", children: [namedButton(16, "Reject")] },
            ],
          },
        ],
      })
    );

    expect(page.elementsCovering(14, 12).map(({ name }) => name)).toStrictEqual(
      ["Reject"]
    );
  });

  it("leaves out text with a transparent color, unless a background paints it", () => {
    expect(
      read(
        { name: "p", children: [transparentText("00:00")] },
        {
          name: "h1",
          styles: { "background-clip": "text" },
          children: [transparentText("Free times")],
        },
        { name: "p", children: [{ text: "10:00" }] }
      ).text
    ).toBe("Free times\n10:00");
  });

  it("names no password, also with no label", () => {
    expect(
      read({
        name: "input",
        attributes: { type: "password", value: "hunter2" },
      }).elements
    ).toStrictEqual([{ kind: "field", name: "", states: "enabled" }]);
  });

  it("gives the label of a hidden checkbox as the checkbox", () => {
    expect(
      read({
        name: "label",
        children: [
          {
            name: "input",
            attributes: { type: "checkbox" },
            styles: { opacity: "0" },
            checked: true,
          },
          { text: "With a balcony" },
        ],
      }).elements
    ).toStrictEqual([
      { kind: "checkbox", name: "With a balcony", states: "enabled,selected" },
    ]);
  });

  it("gives a radio button with a crossed-out label as crossed out", () => {
    const radio = { name: "input", attributes: { type: "radio" } };
    const time = {
      name: "s",
      styles: crossedOut,
      children: [{ text: "10:00" }],
    };
    expect(
      read(
        { name: "label", children: [radio, time] },
        { ...radio, attributes: { type: "radio", id: "later" } },
        { name: "label", attributes: { for: "later" }, children: [time] },
        { name: "label", children: [radio, time, { text: "11:00" }] }
      ).elements
    ).toStrictEqual([
      { kind: "radio", name: "10:00", states: "crossed_out" },
      { kind: "radio", name: "10:00", states: "crossed_out" },
      { kind: "radio", name: "~~10:00~~ 11:00", states: "enabled" },
    ]);
  });

  it("does not count the label of a visible field as an element", () => {
    expect(
      read(
        {
          name: "label",
          attributes: { for: "price" },
          listensToClicks: true,
          children: [{ text: "Highest price" }],
        },
        { name: "input", attributes: { id: "price" } }
      ).elements
    ).toStrictEqual([
      { kind: "field", name: "Highest price", states: "enabled" },
    ]);
  });

  it("disables the elements inside a disabled group", () => {
    expect(
      read({
        name: "fieldset",
        attributes: { disabled: "" },
        children: [{ name: "button", children: [{ text: "Book" }] }],
      }).elements
    ).toStrictEqual([{ kind: "button", name: "Book", states: "disabled" }]);
  });

  it.each([
    ["transparent", { styles: { opacity: "0" } }],
    ["not visible", { styles: { visibility: "hidden" } }],
    ["cut to one pixel", { styles: { "overflow-x": "hidden" }, size: 1 }],
  ])("leaves out text that is %s", (_, plan) => {
    const hidden = { text: "hidden", ...plan };

    expect(
      read({ text: "seen" }, { name: "p", ...plan, children: [hidden] }).text
    ).toBe("seen");
  });

  it("makes the short cells of a table with one listener clickable, and no other table", () => {
    expect(read(table(true)).elements).toStrictEqual([
      { kind: "button", name: "28", states: "enabled" },
    ]);
    expect(read(table(false)).elements).toStrictEqual([]);
  });

  it("makes the days of a week clickable when a part around the table listens, and no other cells", () => {
    expect(read(week(7)).elements.map(({ name }) => name)).toStrictEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
    ]);
    expect(
      read(week(3)).elements.filter(({ name }) => name.length === 1)
    ).toStrictEqual([]);
  });

  it("makes the label of a text field that nobody sees clickable", () => {
    expect(
      read({
        name: "label",
        listensToClicks: true,
        children: [
          { name: "input", styles: { opacity: "0" } },
          { text: "2 people" },
        ],
      }).elements
    ).toStrictEqual([{ kind: "button", name: "2 people", states: "enabled" }]);
  });

  it("makes a day that listens inside a label clickable", () => {
    expect(
      read({
        name: "label",
        children: [
          { name: "span", listensToClicks: true, children: [{ text: "28" }] },
          { name: "span", children: [{ text: "December" }] },
        ],
      }).elements
    ).toStrictEqual([{ kind: "button", name: "28", states: "enabled" }]);
  });

  it("names an arrow that is only an icon, and leaves out a large picture", () => {
    expect(read(arrow(24), arrow(400)).elements).toStrictEqual([
      { kind: "button", name: "icon chevron right", states: "enabled" },
    ]);
  });

  it("keeps what a page only offers out of the settled text", () => {
    const { settledText } = readPageTree(
      nodeOf({
        name: "body",
        children: [
          { name: "p", children: [{ text: "Table for 2" }] },
          namedButton(1, "18:00"),
          namedButton(2, "19:00"),
          {
            name: "button",
            attributes: { "aria-pressed": "true" },
            children: [{ text: "20:00" }],
          },
        ],
      })
    );

    expect(settledText).toBe("Table for 2\n20:00");
  });
});
