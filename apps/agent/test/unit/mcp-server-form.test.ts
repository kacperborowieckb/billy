import { describe, expect, it } from "vitest";

import { maxServerQuestionStatusLength } from "../../src/approval/approval-status.ts";
import { approvalBlocksOf } from "../../src/channels/telegram/approval-keyboard.ts";
import { approvalTextLimit } from "../../src/channels/telegram/telegram-send.ts";
import { serverQuestionFormOf } from "../../src/mcp/mcp-server-form.ts";
import { maxServerQuestionSummaryLength } from "../../src/mcp/mcp-server-question-call.ts";
import {
  serverChoiceLabelOf,
  serverQuestionLineOf,
  fitsOneMessage,
  maxServerQuestionLineLength,
  shownServerQuestionOf,
} from "../../src/mcp/mcp-server-question-text.ts";

const formOf = (
  properties: Record<string, unknown>,
  params: Record<string, unknown> = {}
) => ({
  confirm: {
    method: "elicitation/create",
    params: {
      mode: "form",
      message: "Confirm?",
      requestedSchema: { type: "object", properties },
      ...params,
    },
  },
});

describe("The shape check of a service question", () => {
  it("takes one single-select enum field with its labels in the order of the service", () => {
    expect(
      serverQuestionFormOf(
        formOf({
          approval_choice: {
            type: "string",
            enum: ["ALLOW_ONCE", "ALLOW_TOOL_ALWAYS", "DENY_ONCE"],
            enumNames: ["Allow once", "Always allow", "Deny"],
          },
        })
      )
    ).toEqual({
      inputKey: "confirm",
      message: "Confirm?",
      field: "approval_choice",
      choices: [
        { value: "ALLOW_ONCE", label: "Allow once" },
        { value: "ALLOW_TOOL_ALWAYS", label: "Always allow" },
        { value: "DENY_ONCE", label: "Deny" },
      ],
    });
  });

  it("uses the value as the label when the enum has no names", () => {
    expect(
      serverQuestionFormOf(
        formOf({ choice: { type: "string", enum: ["YES", "NO"] } })
      )?.choices
    ).toEqual([
      { value: "YES", label: "YES" },
      { value: "NO", label: "NO" },
    ]);
  });

  it("takes a oneOf field with const and title, and a form without a mode", () => {
    const inputRequests = formOf({
      choice: {
        type: "string",
        oneOf: [
          { const: "a", title: "First" },
          { const: "b", title: "Second" },
        ],
      },
    });
    const { mode: _mode, ...params } = inputRequests.confirm.params;
    expect(
      serverQuestionFormOf({ confirm: { ...inputRequests.confirm, params } })
        ?.choices
    ).toEqual([
      { value: "a", label: "First" },
      { value: "b", label: "Second" },
    ]);
  });

  it("takes a form that requires its one field", () => {
    expect(
      serverQuestionFormOf(
        formOf(
          {},
          {
            requestedSchema: {
              type: "object",
              properties: { confirmed: { type: "boolean" } },
              required: ["confirmed"],
            },
          }
        )
      )?.field
    ).toBe("confirmed");
  });

  it("takes a boolean field as Yes and No", () => {
    expect(
      serverQuestionFormOf(formOf({ confirmed: { type: "boolean" } }))?.choices
    ).toEqual([
      { value: true, label: "Yes" },
      { value: false, label: "No" },
    ]);
  });

  it.each([
    ["no input request", {}],
    [
      "two input requests",
      {
        ...formOf({ a: { type: "boolean" } }),
        other: formOf({ a: { type: "boolean" } }).confirm,
      },
    ],
    ["two fields", formOf({ a: { type: "boolean" }, b: { type: "boolean" } })],
    ["a text field", formOf({ note: { type: "string" } })],
    ["a number field", formOf({ count: { type: "number" } })],
    [
      "a multi-select field",
      formOf({
        days: {
          type: "array",
          items: { type: "string", enum: ["mon", "tue"] },
        },
      }),
    ],
    [
      "enum names that do not match the values",
      formOf({
        choice: { type: "string", enum: ["A", "B"], enumNames: ["Only A"] },
      }),
    ],
    ["an empty enum", formOf({ choice: { type: "string", enum: [] } })],
    [
      "two labels that look the same after cleaning",
      formOf({
        choice: {
          type: "string",
          enum: ["A", "B"],
          enumNames: ["Allow", " Allow"],
        },
      }),
    ],
    [
      "two labels that differ only by an invisible character before the cut",
      formOf({
        choice: {
          type: "string",
          enum: ["ONCE", "ALWAYS"],
          enumNames: [
            `${"a".repeat(120)} once`,
            `\u200B${"a".repeat(120)} always`,
          ],
        },
      }),
    ],
    [
      "two labels that first differ after the shown length",
      formOf({
        choice: {
          type: "string",
          enum: ["ONCE", "ALWAYS"],
          enumNames: [`${"a".repeat(120)} once`, `${"a".repeat(120)} always`],
        },
      }),
    ],
    [
      "a required field that the form does not show",
      formOf(
        { confirmed: { type: "boolean" } },
        {
          requestedSchema: {
            type: "object",
            properties: { confirmed: { type: "boolean" } },
            required: ["confirmed", "reason"],
          },
        }
      ),
    ],
    [
      "URL mode",
      formOf({ a: { type: "boolean" } }, { mode: "url", url: "https://x" }),
    ],
    ["a sampling request", { sample: { method: "sampling/createMessage" } }],
    ["a roots request", { roots: { method: "roots/list" } }],
  ])("refuses %s", (_shape, inputRequests) => {
    expect(serverQuestionFormOf(inputRequests)).toBeUndefined();
  });
});

describe("The text of a service question for the Owner", () => {
  it("removes Markdown, quotes the text, and names the service", () => {
    expect(
      serverQuestionLineOf(
        "Google Calendar",
        "## Delete event\n**Lunch** with [Ana](mailto:ana@example.com) at `12:00`\n- 2 guests"
      )
    ).toBe(
      'Google Calendar asks: "Delete event Lunch with Ana at 12:00 2 guests"'
    );
  });

  it("cuts a long text and keeps a quote of the service from closing the quote", () => {
    const line = serverQuestionLineOf(
      "Google Calendar",
      `He said "done" ${"x".repeat(700)}`
    );
    expect(line.startsWith(`Google Calendar asks: "He said 'done' x`)).toBe(
      true
    );
    expect(line.endsWith('..."')).toBe(true);
    expect(line.length).toBeLessThan(650);
  });

  it("numbers the buttons and lists the full labels when two labels look alike or one looks like Decline", () => {
    const long = `Allow for ${"a".repeat(40)}`;
    expect(
      shownServerQuestionOf({
        serviceName: "Calendar",
        form: {
          inputKey: "confirm",
          message: "Choose",
          field: "choice",
          choices: [
            { value: "A", label: `${long} once` },
            { value: "B", label: `${long} always` },
            { value: "C", label: "decline" },
          ],
        },
      })
    ).toEqual({
      line: `Calendar asks: "Choose"\n1. "${long} once"\n2. "${long} always"\n3. "decline"`,
      choiceLabels: [
        `1. Allow for ${"a".repeat(22)}...`,
        `2. Allow for ${"a".repeat(22)}...`,
        "3. decline",
      ],
    });
  });

  it("keeps the largest message that fits within the Telegram limit with room for its status", () => {
    const [block, ...more] = approvalBlocksOf(
      [
        {
          pendingApprovalId: "q1",
          summary: "\u{1F600}".repeat(maxServerQuestionSummaryLength / 2),
          serverQuestion: {
            line: "\u{1F600}".repeat(maxServerQuestionLineLength / 2),
            choiceLabels: ["1", "2"],
          },
        },
      ],
      approvalTextLimit
    );

    expect(more).toEqual([]);
    expect(
      (block?.text.length ?? Infinity) + 1 + maxServerQuestionStatusLength
    ).toBeLessThanOrEqual(approvalTextLimit);
  });

  it.each([
    { kind: "ascii", text: "L", fits: true },
    { kind: "emoji", text: "\u{1F600}", fits: false },
  ])(
    "decides if the largest $kind question fits one message",
    ({ text, fits }) => {
      const [label, message, name] = [text, text, text];
      const shown = shownServerQuestionOf({
        serviceName: name.repeat(3000),
        form: {
          inputKey: "confirm",
          message: message.repeat(5000),
          field: "choice",
          choices: [
            { value: "A", label: `0 ${label.repeat(300)}` },
            ...Array.from({ length: 9 }, (_, index) => ({
              value: `V${index}`,
              label: `${index + 1} ${label.repeat(300)}`,
            })),
          ],
        },
      });

      expect(fitsOneMessage(shown)).toBe(fits);
    }
  );

  it("lists the full labels when a button label is cut", () => {
    expect(
      shownServerQuestionOf({
        serviceName: "Calendar",
        form: {
          inputKey: "confirm",
          message: "Choose",
          field: "choice",
          choices: [
            { value: "A", label: `Allow for ${"a".repeat(40)}` },
            { value: "B", label: "Deny" },
          ],
        },
      }).line
    ).toBe(
      `Calendar asks: "Choose"\n1. "Allow for ${"a".repeat(40)}"\n2. "Deny"`
    );
  });

  it("cuts a button label at the limit", () => {
    expect(serverChoiceLabelOf(`Allow ${"a".repeat(40)}`)).toBe(
      `Allow ${"a".repeat(26)}...`
    );
  });
});
