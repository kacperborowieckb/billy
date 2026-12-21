type Shape = readonly number[];

const open: Shape = [
  -6, 0, -6, -5.52, -3.31, -10, 0, -10, 3.31, -10, 6, -5.52, 6, 0, 6, 2.76,
  5.33, 5.26, 4.24, 7.07, 3.16, 8.88, 1.66, 10, 0, 10, -1.66, 10, -3.16, 8.88,
  -4.24, 7.07, -5.33, 5.26, -6, 2.76, -6, 0,
];
const happy: Shape = [
  -8, 1, -7, -2, -4, -6, 0, -6, 4, -6, 7, -2, 8, 1, 9, 4, 5, 6, 3.5, 3, 2, 0, 1,
  -1, 0, -1, -1, -1, -2, 0, -3.5, 3, -5, 6, -9, 4, -8, 1,
];
const asleep: Shape = [
  -8, 1, -8, -4, -5, 1, 0, 1, 5, 1, 8, -4, 8, 1, 8, 2, 7, 3, 5.5, 4, 4, 5, 2, 6,
  0, 6, -2, 6, -4, 5, -5.5, 4, -7, 3, -8, 2, -8, 1,
];

const focused: Shape = open.map((value, index) =>
  index % 2 === 1 && value < 0 ? value * 0.34 : value
);

const round = (value: number) => Math.round(value * 100) / 100;

export const eyeShape = (
  happiness: number,
  sleepiness: number,
  focus: number
) => {
  const points = open.map((wide, index) => {
    const from = wide + ((focused[index] ?? wide) - wide) * focus;
    const awake = from + ((happy[index] ?? from) - from) * happiness;
    return round(awake + ((asleep[index] ?? awake) - awake) * sleepiness);
  });
  return `M${points.slice(0, 2).join(" ")}C${points.slice(2).join(" ")}Z`;
};

const clothBegins = 58;
const clothEnds = 118;

export const floatingShape = (shape: string, seconds: number, drift: number) =>
  shape.replaceAll(
    /(?<left>[\d.]+) (?<top>[\d.]+)/gu,
    (_, left: string, top: string) => {
      const x = Number(left);
      const y = Number(top);
      const depth = (y - clothBegins) / (clothEnds - clothBegins);
      const loose = Math.max(0, Math.min(1, depth)) ** 1.5 * drift;
      const tail = Math.max(0, 1 - x / 70);
      const wave = seconds * 2.6 + x * 0.055;
      const movedX = x + loose * (Math.sin(wave - 0.9) * 3 - tail * 5);
      const movedY = y + loose * Math.sin(wave) * (3.4 + tail * 4);
      return `${round(movedX)} ${round(movedY)}`;
    }
  );
