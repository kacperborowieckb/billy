import { describe, expect, it } from "vitest";

import type { McpToolCopy } from "../../src/mcp/mcp-tool-copy.ts";
import { keepsMcpToolMeaning } from "../../src/mcp/mcp-tool-meaning.ts";

const copy = (change: Partial<McpToolCopy> = {}): McpToolCopy => ({
  name: "create_event",
  description: "Creates an event",
  inputSchema: {
    type: "object",
    description: "Request message",
    properties: {
      summary: { type: "string", description: "Title of the event" },
      description: { type: "string", description: "Notes of the event" },
      guests: {
        type: "array",
        items: { type: "string", description: "An address" },
      },
      status: { type: "string", enum: ["confirmed", "tentative"] },
    },
    required: ["summary"],
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
  ...change,
});

const withSchema = (
  change: (properties: Record<string, unknown>) => Record<string, unknown>
): McpToolCopy => {
  const { inputSchema } = copy();
  return copy({
    inputSchema: {
      ...inputSchema,
      properties: change(inputSchema.properties as Record<string, unknown>),
    } as McpToolCopy["inputSchema"],
  });
};

describe("a tool definition that keeps its meaning", () => {
  it.each([
    { name: "the same definition", live: copy() },
    {
      name: "another tool description",
      live: copy({ description: "Creates a new event, today is 2026-12-02" }),
    },
    {
      name: "other words in the schema, also in a property that is named description",
      live: withSchema((properties) => ({
        ...properties,
        summary: { type: "string", description: "Other words" },
        description: { type: "string", title: "Notes" },
      })),
    },
    {
      name: "another description of the items of an array",
      live: withSchema((properties) => ({
        ...properties,
        guests: {
          type: "array",
          items: { type: "string", description: "Other words" },
        },
      })),
    },
    {
      name: "other words in a tuple of items and in a schema dependency",
      live: copy({
        inputSchema: {
          ...copy().inputSchema,
          items: [{ type: "string", description: "New" }],
          dependencies: { summary: { type: "object", title: "New" } },
        },
      }),
      previous: copy({
        inputSchema: {
          ...copy().inputSchema,
          items: [{ type: "string", description: "Old" }],
          dependencies: { summary: { type: "object", title: "Old" } },
        },
      }),
    },
  ] as { name: string; live: McpToolCopy; previous?: McpToolCopy }[])(
    "is kept with $name",
    async ({ live, previous }) => {
      expect(await keepsMcpToolMeaning(previous ?? copy(), live)).toBe(true);
    }
  );

  it.each([
    {
      name: "a new property",
      live: withSchema((properties) => ({
        ...properties,
        visibility: { type: "string" },
      })),
    },
    {
      name: "a removed property",
      live: withSchema(({ guests: _guests, ...properties }) => properties),
    },
    {
      name: "another type",
      live: withSchema((properties) => ({
        ...properties,
        summary: { type: "number", description: "Title of the event" },
      })),
    },
    {
      name: "another list of values",
      live: withSchema((properties) => ({
        ...properties,
        status: { type: "string", enum: ["confirmed", "cancelled"] },
      })),
    },
    {
      name: "another default value",
      live: withSchema((properties) => ({
        ...properties,
        status: { type: "string", default: { description: "x" } },
      })),
    },
    {
      name: "another required property",
      live: copy({
        inputSchema: { ...copy().inputSchema, required: ["summary", "status"] },
      }),
    },
    {
      name: "another destructive hint",
      live: copy({ annotations: { readOnlyHint: false } }),
    },
    {
      name: "another read only hint",
      live: copy({
        annotations: { readOnlyHint: true, destructiveHint: false },
      }),
    },
    {
      name: "another rule under a key that is named like a wording keyword",
      live: copy({
        inputSchema: {
          ...copy().inputSchema,
          dependentRequired: { description: ["summary"] },
        },
      }),
      previous: copy({
        inputSchema: {
          ...copy().inputSchema,
          dependentRequired: { description: ["status"] },
        },
      }),
    },
    { name: "another name", live: copy({ name: "update_event" }) },
  ] as { name: string; live: McpToolCopy; previous?: McpToolCopy }[])(
    "is lost with $name",
    async ({ live, previous }) => {
      expect(await keepsMcpToolMeaning(previous ?? copy(), live)).toBe(false);
    }
  );
});
