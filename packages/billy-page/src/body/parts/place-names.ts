export interface AxisRoom {
  readonly start: number;
  readonly end: number;
}

export interface PlacedName {
  readonly index: number;
  readonly left: number;
}

const namesAtStep = (
  widths: readonly number[],
  { start, end }: AxisRoom,
  step: number
): readonly PlacedName[] =>
  widths.flatMap((width, index) => {
    if (index % step !== 0) {
      return [];
    }
    const center = ((index + 0.5) / widths.length) * end;
    const left = Math.max(start, Math.min(end - width, center - width / 2));
    return [{ index, left }];
  });

const areApart = (
  names: readonly PlacedName[],
  widths: readonly number[],
  gap: number
) =>
  names.every(({ left }, place) => {
    const before = names[place - 1];
    return (
      before === undefined ||
      before.left + (widths[before.index] ?? 0) + gap <= left
    );
  });

export const placeNames = (
  widths: readonly number[],
  room: AxisRoom,
  gap: number
): readonly PlacedName[] => {
  for (let step = 1; step < widths.length; step += 1) {
    const names = namesAtStep(widths, room, step);
    if (areApart(names, widths, gap)) {
      return names;
    }
  }
  return namesAtStep(widths, room, Math.max(1, widths.length));
};
