import { describe, expect, it } from "vitest";

import type { PageNode } from "../../src/browser/page-snapshot.ts";
import { readPageTree } from "../../src/browser/read-page-tree.ts";

interface NodePlan {
  readonly id?: number;
  readonly name?: string;
  readonly text?: string;
  readonly attributes?: Readonly<Record<string, string>>;
  readonly styles?: Readonly<Record<string, string>>;
  readonly size?: number;
  readonly checked?: boolean;
  readonly listensToClicks?: boolean;
  readonly children?: readonly NodePlan[];
}

const nodeOf = (
  {
    id = 1,
    name = "#text",
    text = "",
    attributes = {},
    styles = {},
    size = 20,
    checked = false,
    listensToClicks = false,
    children = [],
  }: NodePlan,
  parent?: PageNode
): PageNode => {
  const node: PageNode = {
    name,
    isText: name === "#text",
    backendNodeId: id,
    parent,
    children: [],
    attributes: new Map(Object.entries(attributes)),
    value: undefined,
    checked,
    optionSelected: false,
    listensToClicks,
    source: text,
    layout: {
      styles: { display: "block", visibility: "visible", ...styles },
      width: size,
      height: size,
      right: size,
      bottom: size,
      text,
    },
  };
  node.children.push(...children.map((child) => nodeOf(child, node)));
  return node;
};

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
});
