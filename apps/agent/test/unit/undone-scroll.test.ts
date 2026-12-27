import { describe, expect, it } from "vitest";

import { scrolledWithUndo } from "../../src/browser/undone-scroll.ts";

const pageWith = (places: readonly (readonly [number, number])[]) => {
  const waiting = [...places];
  const undone: unknown[] = [];
  const call = (_declaration: string, argument?: Record<string, unknown>) => {
    if (argument !== undefined) {
      undone.push(argument["value"]);
      return Promise.resolve();
    }
    const [left, top] = waiting.shift() ?? [0, 0];
    return Promise.resolve([{ left, top }]);
  };
  return { call, undone };
};

const scroll = () => Promise.resolve();

describe(scrolledWithUndo, () => {
  it("puts a box back that only code can scroll", async () => {
    const { call, undone } = pageWith([
      [0, 0],
      [320, 0],
    ]);

    const undo = await scrolledWithUndo(call, scroll);
    expect(undone).toStrictEqual([]);
    await undo();

    expect(undone).toStrictEqual([
      { before: [{ left: 0, top: 0 }], after: [{ left: 320, top: 0 }] },
    ]);
  });

  it("does nothing when no box moved", async () => {
    const { call, undone } = pageWith([
      [40, 0],
      [40, 0],
    ]);

    await (
      await scrolledWithUndo(call, scroll)
    )();

    expect(undone).toStrictEqual([]);
  });
});
