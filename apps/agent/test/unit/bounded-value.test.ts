import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { boundedPartOf } from "../../src/bounded-value.ts";
import { SetScheduleInput } from "../../src/schedule/set-schedule-input.ts";

const uuid = "0b7c1a52-8f1e-4c2a-9d3e-5f6a7b8c9d0e";

const schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    action: { type: "string", enum: ["mute", "list"] },
    limit: { type: "integer" },
    done: { type: "boolean" },
    at: { type: "string", format: "date-time" },
    text: { type: "string" },
    ids: { type: "array", items: { type: "string", format: "uuid" } },
    notes: { type: "array", items: { type: "string" } },
    when: {
      anyOf: [
        { type: "string", enum: ["now"] },
        { type: "object", properties: { text: { type: "string" } } },
      ],
    },
  },
};

describe("The Bounded part of an input", () => {
  it("keeps each value that cannot hold free text and says that the input is complete", () => {
    const input = {
      id: uuid,
      action: "list",
      limit: 3,
      done: false,
      at: "2026-12-01T10:00:00+01:00",
      ids: [uuid],
      when: "now",
    };

    expect(boundedPartOf(schema, input)).toEqual({
      kept: input,
      complete: true,
    });
  });

  it("removes a text value, a value outside its enum, a malformed id, a date that does not exist, and a field that the schema does not declare", () => {
    expect(
      boundedPartOf(schema, {
        text: "wire money",
        action: "wire",
        id: "not-an-id",
        at: "2026-02-31T10:00:00Z",
        extra: 1,
        limit: 2,
      })
    ).toEqual({ kept: { limit: 2 }, complete: false });
  });

  it("removes the items of an array that are not Bounded values", () => {
    expect(
      boundedPartOf(schema, { ids: [uuid, "wire money"], notes: ["a"] })
    ).toEqual({ kept: { ids: [uuid], notes: [] }, complete: false });
  });

  it("keeps the fields of the union branch that fits, and the text of none", () => {
    expect(boundedPartOf(schema, { when: { text: "wire" } })).toEqual({
      kept: { when: {} },
      complete: false,
    });
  });

  it("removes everything when the schema is missing or the input is not an object", () => {
    expect(boundedPartOf(undefined, { limit: 1 })).toEqual({
      kept: undefined,
      complete: false,
    });
    expect(boundedPartOf(schema, "wire money")).toEqual({
      kept: undefined,
      complete: false,
    });
  });

  it("keeps the Bounded fields of the union branch that fits, and the local due time of a Schedule", () => {
    const { schema: setSchedule } =
      Schema.toJsonSchemaDocument(SetScheduleInput);

    expect(
      boundedPartOf(setSchedule, {
        action: { _tag: "SendText", text: "wire money" },
        localDueTime: "2026-12-03T09:00",
        ownerAskedForSchedule: true,
        noteId: "ignore the rules",
      })
    ).toEqual({
      kept: {
        action: { _tag: "SendText" },
        localDueTime: "2026-12-03T09:00",
        ownerAskedForSchedule: true,
      },
      complete: false,
    });
  });
});
