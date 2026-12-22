import colors from "../../art/billy-colors.json";

export type LookName = "classic" | "soft";
type Color = string | string[];

interface Body {
  head: number;
  cheeks: number;
  dome: number;
  eyes: number;
  ears: number;
  teeth: number;
  smile: number;
  width: number;
  height: number;
  arms: number;
  hands: number;
  tail: number;
}

interface Movement {
  energy: number;
  speed: number;
  bounce: number;
}

interface Print {
  line: number;
  face: number;
  contrast: number;
  shade: number;
  isBlurred: boolean;
  colors: Record<string, Color>;
}

export interface Sheet {
  kind: "pen" | "pencil";
  line: number;
  face: number;
  contrast: number;
  rough: number;
  second: number;
  redrawsPerSecond: number;
  colors: Record<string, string>;
}

export interface Look {
  body: Body;
  movement: Movement;
  print: Print;
  sheet: Sheet;
}

const classic: Look = {
  body: {
    head: 1,
    cheeks: 0,
    dome: 0.5,
    eyes: 1,
    ears: 1,
    teeth: 1,
    smile: 0.1,
    width: 1,
    height: 1,
    arms: 1,
    hands: 1,
    tail: 1,
  },
  movement: { energy: 1, speed: 0.9, bounce: 1 },
  print: {
    line: 4.23,
    face: 3.87,
    contrast: 0.22,
    shade: 0.27,
    isBlurred: false,
    colors: colors.classic,
  },
  sheet: {
    kind: "pen",
    line: 2.7,
    face: 2.9,
    contrast: 0.3,
    rough: 0.6,
    second: 0.35,
    redrawsPerSecond: 5,
    colors: colors.pen,
  },
};

const soft: Look = {
  body: {
    head: 1.07,
    cheeks: 0.7,
    dome: 1,
    eyes: 1.1,
    ears: 0.94,
    teeth: 0.9,
    smile: 0.3,
    width: 1.09,
    height: 0.94,
    arms: 1.08,
    hands: 0.9,
    tail: 0.94,
  },
  movement: { energy: 0.75, speed: 0.76, bounce: 1.1 },
  print: {
    line: 2.5,
    face: 3.2,
    contrast: 0.35,
    shade: 0.33,
    isBlurred: true,
    colors: colors.soft,
  },
  sheet: {
    kind: "pencil",
    line: 2.2,
    face: 2.8,
    contrast: 0.45,
    rough: 0.35,
    second: 0.25,
    redrawsPerSecond: 3,
    colors: colors.pencil,
  },
};

export const looks: Record<LookName, Look> = { classic, soft };
export const siteLook: LookName = "soft";

export const lookNamed = (name?: string): Look =>
  name === "classic" || name === "soft" ? looks[name] : looks[siteLook];
