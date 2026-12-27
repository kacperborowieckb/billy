import { Schema } from "effect";

const PlacesSchema = Schema.Array(
  Schema.Struct({ left: Schema.Number, top: Schema.Number })
);

type Places = typeof PlacesSchema.Type;

export type CallOnElement = (
  functionDeclaration: string,
  argument?: Record<string, unknown>
) => Promise<unknown>;

const placesOfFixedBoxes = `function () {
  const places = [];
  for (let box = this.parentElement; box !== null; box = box.parentElement) {
    if (getComputedStyle(box).overflowX === "hidden") {
      places.push({ left: box.scrollLeft, top: box.scrollTop });
    }
  }
  return places;
}`;

const putBack = `function ({ before, after }) {
  let index = 0;
  for (let box = this.parentElement; box !== null; box = box.parentElement) {
    if (getComputedStyle(box).overflowX !== "hidden") continue;
    const [was, moved] = [before[index], after[index]];
    index += 1;
    if (was === undefined || moved === undefined) return;
    if (box.scrollLeft === moved.left && was.left !== moved.left) box.scrollLeft = was.left;
    if (box.scrollTop === moved.top && was.top !== moved.top) box.scrollTop = was.top;
  }
}`;

const placesNow = async (call: CallOnElement) =>
  Schema.decodeUnknownSync(PlacesSchema)(await call(placesOfFixedBoxes));

const isMoved = (before: Places, after: Places) =>
  before.some(
    ({ left, top }, index) =>
      left !== after[index]?.left || top !== after[index]?.top
  );

const nothingToUndo = () => Promise.resolve();

export const scrolledWithUndo = async (
  call: CallOnElement,
  scroll: () => Promise<void>
): Promise<() => Promise<void>> => {
  const before = await placesNow(call);
  await scroll();
  const after = await placesNow(call);
  return isMoved(before, after)
    ? async () => {
        await call(putBack, { value: { before, after } });
      }
    : nothingToUndo;
};
