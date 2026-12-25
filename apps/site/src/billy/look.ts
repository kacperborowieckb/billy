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

export interface Look {
  body: Body;
  movement: Movement;
}

export interface Pens {
  paper: string;
  ink: string;
  accent: string;
}

export const billyLook: Look = {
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
};
