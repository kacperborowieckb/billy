const fraction = (value: number) => value - Math.floor(value);

const hash = (x: number, y: number) => {
  const a = fraction(x * 123.34);
  const b = fraction(y * 456.21);
  const push = a * (a + 45.32) + b * (b + 45.32);
  return fraction((a + push) * (b + push));
};

const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;

const ease = (value: number) => value * value * (3 - 2 * value);

const noise = (x: number, y: number) => {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  const shareX = ease(x - cellX);
  return mix(
    mix(hash(cellX, cellY), hash(cellX + 1, cellY), shareX),
    mix(hash(cellX, cellY + 1), hash(cellX + 1, cellY + 1), shareX),
    ease(y - cellY)
  );
};

export interface LinePoint {
  across: number;
  rise: number;
  seconds: number;
}

export const waterLine = ({ across, rise, seconds }: LinePoint) =>
  mix(1.12, -0.12, rise) +
  Math.sin(across * 6 + seconds * 0.8) * 0.018 +
  (noise(across * 5, seconds * 0.45) - 0.5) * 0.07;
