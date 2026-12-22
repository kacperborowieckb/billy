export const rest = {
  lift: 0,
  lean: 0,
  stretch: 0,
  lookX: 0,
  lookY: 0,
  happy: 0,
  asleep: 0,
  leftRaise: 0,
  leftWave: 0,
  rightRaise: 0,
  star: 0,
  starLift: 0,
  turn: 1,
  drift: 0,
  busy: 0,
  focus: 0,
  rightFront: 0,
  starFront: 0,
};

export type Channel = keyof typeof rest;
export type Pose = Partial<Record<Channel, number>>;
export type Act = readonly (readonly [seconds: number, pose: Pose])[];

const settle = {};

const lookAround: Act = [
  [0, { lookX: -5, lean: -4 }],
  [1, { lookX: 5, lean: 4 }],
  [2.1, { lookY: -5 }],
  [3, settle],
];

const hum: Act = [
  [0, { lean: -7, happy: 1 }],
  [0.55, { lean: 7, happy: 1 }],
  [1.1, { lean: -7, happy: 1 }],
  [1.65, { lean: 7, happy: 1 }],
  [2.2, settle],
];

const stretchOut: Act = [
  [0, { stretch: -0.1, lift: 4, asleep: 1, leftRaise: -0.3 }],
  [
    0.5,
    {
      stretch: 0.12,
      lift: -6,
      asleep: 1,
      leftRaise: 1,
      rightRaise: 1,
    },
  ],
  [1.5, { happy: 1 }],
  [2.1, settle],
];

const hop: Act = [
  [0, { stretch: -0.12, lift: 4 }],
  [0.14, { stretch: 0.1, lift: -18, happy: 1, leftRaise: 0.6 }],
  [0.4, { stretch: -0.08, lift: 2, happy: 1 }],
  [0.62, settle],
];

const wave: Act = [
  [0, { leftRaise: 1, leftWave: -18, lean: -5, happy: 1 }],
  [0.22, { leftRaise: 1, leftWave: 30, lean: -5, happy: 1 }],
  [0.44, { leftRaise: 1, leftWave: -18, lean: -5, happy: 1 }],
  [0.66, { leftRaise: 1, leftWave: 30, lean: -5, happy: 1 }],
  [0.9, settle],
];

const nap: Act = [
  [0, { asleep: 1, lean: 8, lift: 5, stretch: -0.05 }],
  [4.6, { lift: -4, stretch: 0.06, lookX: -4 }],
  [5.2, { lookX: 4 }],
  [5.9, settle],
];

const toss: Act = [
  [0, { starLift: -4, lift: 3, lookX: 4, lookY: -2 }],
  [0.2, { starLift: 34, lift: -4, lookX: 4, lookY: -6 }],
  [0.62, { starLift: 0, lookX: 4, lookY: -2, happy: 1 }],
  [1.3, settle],
];

export const acts = { wave, hop, toss } as const;
export const idleActs = [lookAround, hum, stretchOut, hop, nap] as const;
export const airActs = [lookAround, hum] as const;
export const starActs = [toss, lookAround, hum, toss, wave] as const;
