import { describe, expect, it } from "vitest";

import { fieldsOf } from "../../src/billy-page/research-fields.ts";

describe("The fields of a research result", () => {
  it("name every field and its type, and hold no value of the result", () => {
    expect(
      fieldsOf({
        flats: [
          { name: "Flat by the park", price: 2800, photo: null },
          { name: "Flat by the river", photo: { picture: 1 }, seen: true },
        ],
        best: "Flat by the park",
        tags: [],
      })
    ).toBe(
      '{"flats": [{"name": string, "price": number, "photo": {"picture": number}, "seen": boolean}], "best": string, "tags": []}'
    );
  });
});
