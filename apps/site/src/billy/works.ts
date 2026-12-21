import type { Pose } from "./acts";

export interface Move {
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  lookX: number;
  lookY: number;
  lean: number;
  lift: number;
  happy: number;
  star: number;
}

export interface Work {
  pose: Pose;
  light?: string;
  move: (seconds: number) => Partial<Move>;
  paint?: (light: SVGElement, seconds: number) => void;
}

const unit = (value: number) => Math.max(0, Math.min(1, value));
const glow = '<circle class="w-warmth" r="26" fill="url(#wisp-glow)"/>';

const set = (
  root: SVGElement,
  selector: string,
  attributes: Record<string, string | number>
) => {
  const element = root.querySelector(selector);
  for (const [name, value] of Object.entries(attributes)) {
    element?.setAttribute(name, String(value));
  }
};

const placeGlow = (
  light: SVGElement,
  { x, y, size }: { x: number; y: number; size: number }
) =>
  set(light, ".w-warmth", {
    transform: `translate(${x} ${y}) scale(${size})`,
  });

const inBursts = (seconds: number, every: number, share: number) => {
  const at = (seconds % every) / every;
  return unit(at * 12) * unit((share - at) * 12);
};

const star: Work = {
  pose: { rightFront: 1, focus: 0.25, lookY: 5, star: 1, starFront: 1 },
  move: (seconds) => {
    const turn = seconds * 5;
    return {
      leftX: 2 + Math.cos(turn) * 3,
      leftY: 12 + Math.sin(turn) * 4,
      rightX: 4 - Math.cos(turn) * 3,
      rightY: 9 - Math.sin(turn) * 4,
      lookX: 1 + Math.sin(seconds * 2.5) * 1.5,
      lean: Math.sin(seconds * 2.5) * 3,
      star: 0.3 + unit(seconds / 3) * 0.55 + Math.sin(seconds * 8) * 0.04,
    };
  },
};

const kneadSeconds = 0.95;
const pressAt = (seconds: number) =>
  Math.sin((seconds / kneadSeconds) * Math.PI * 2);

const knead: Work = {
  pose: { rightFront: 1, lookY: 5, focus: 0.2 },
  light: `${glow}<ellipse class="w-dough"/>`,
  move: (seconds) => {
    const press = pressAt(seconds);
    return {
      leftX: 8 + press * 6,
      leftY: 6 - press * 4,
      rightX: 1 + press * 6,
      rightY: 0 + press * 4,
      lookX: press * 2.5,
      lean: press * 6,
      lift: Math.abs(press) * 2,
    };
  },
  paint: (light, seconds) => {
    const press = pressAt(seconds);
    const squeeze = Math.abs(press) * 3.5;
    const x = 84 + press * 4;
    placeGlow(light, { x, y: 94, size: 1 });
    set(light, ".w-dough", {
      cx: x,
      cy: 94,
      rx: 15 - squeeze,
      ry: 12 + squeeze,
      transform: `rotate(${press * 22} ${x} 94)`,
    });
  },
};

const shake: Work = {
  pose: { rightFront: 1 },
  light: glow,
  move: (seconds) => {
    const pace = inBursts(seconds, 2.2, 0.6);
    const rattle = Math.sin(seconds * 24) * 6 * pace;
    const listens = 1 - pace;
    return {
      leftX: 53,
      leftY: -4 + rattle,
      rightX: 16,
      rightY: -8 + rattle,
      lookX: 3 + listens * 2,
      lookY: 2 - listens * 3,
      lean: 2 + listens * 9,
      happy: pace,
    };
  },
  paint: (light, seconds) =>
    placeGlow(light, {
      x: 115,
      y: 82,
      size: 0.6 + unit(seconds / 3) * 0.5 + Math.sin(seconds * 6) * 0.08,
    }),
};

const works = [star, knead, shake] as const;

export const anotherWork = (previous?: Work): Work => {
  const others = works.filter((work) => work !== previous);
  return others[Math.floor(Math.random() * others.length)] ?? star;
};

const resting: Move = {
  leftX: 0,
  leftY: 0,
  rightX: 0,
  rightY: 0,
  lookX: 0,
  lookY: 0,
  lean: 0,
  lift: 0,
  happy: 0,
  star: 1,
};
const moveNames = Object.keys(resting) as (keyof Move)[];

export const moveOf = (
  work: Work | undefined,
  seconds: number,
  busy: number
): Move => {
  const full = { ...resting, ...work?.move(seconds) };
  return Object.fromEntries(
    moveNames.map((name) => [
      name,
      resting[name] + (full[name] - resting[name]) * busy,
    ])
  ) as unknown as Move;
};
