import { describe, expect, it } from "vitest";

import { partitionByDelivery } from "./delivery.ts";

describe("partitionByDelivery", () => {
  it("takes the messages that the Delivery names and keeps the others apart", () => {
    const arrived = [
      { messageId: 11, text: "buy the gift" },
      { messageId: 12, text: "Reminder set" },
      { messageId: 13, text: "second part" },
    ];

    const { delivered, unprompted } = partitionByDelivery(arrived, [
      "12",
      "13",
    ]);

    expect(delivered.map(({ text }) => text)).toEqual([
      "Reminder set",
      "second part",
    ]);
    expect(unprompted.map(({ text }) => text)).toEqual(["buy the gift"]);
  });

  it("takes no message when the Delivery names none", () => {
    const { delivered, unprompted } = partitionByDelivery(
      [{ messageId: 11 }, {}],
      []
    );

    expect(delivered).toEqual([]);
    expect(unprompted).toHaveLength(2);
  });
});
