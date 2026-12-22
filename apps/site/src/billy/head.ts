import type { Scene } from "./body";
import type { Outline, Point } from "./curves";
import { clamp, noise, oval, rotated, scaled } from "./curves";
import { drawEyes } from "./eyes";
import type { Ink } from "./ink";
import type { Place } from "./space";

const skull: Outline = [
  [104, 49],
  [118, 35],
  [136, 27],
  [156, 26],
  [175, 32],
  [191, 44],
  [204, 61],
  [218, 78],
  [227, 94],
  [224, 110],
  [212, 123],
  [192, 132],
  [166, 139],
  [138, 138],
  [112, 132],
  [91, 122],
  [81, 107],
  [86, 92],
  [90, 78],
  [96, 64],
];
const mask: Outline = [
  [108, 95],
  [124, 91],
  [142, 94],
  [156, 90],
  [168, 79],
  [184, 76],
  [206, 80],
  [227, 94],
  [225, 110],
  [212, 123],
  [184, 138],
  [160, 140],
  [132, 133],
  [113, 119],
  [102, 106],
];
const maskLight: Outline = [
  [114, 97],
  [126, 93],
  [142, 96],
  [157, 92],
  [169, 81],
  [184, 78],
  [205, 82],
  [224, 94],
  [216, 107],
  [196, 120],
  [172, 129],
  [146, 125],
  [122, 115],
  [112, 106],
];
const cheek: Outline = [
  [82, 92],
  [96, 97],
  [104, 110],
  [112, 122],
  [136, 134],
  [166, 142],
  [139, 141],
  [118, 138],
  [98, 132],
  [86, 124],
  [78, 112],
  [76, 102],
];
const lock: Outline = [
  [130, 29],
  [135, 23],
  [142, 21],
  [148, 21],
  [150, 14],
  [158, 13],
  [163, 19],
  [170, 19],
  [175, 24],
  [179, 34],
  [166, 42],
  [146, 40],
];
const tufts: readonly Outline[] = [
  [
    [124, 45],
    [139, 40],
    [156, 47],
  ],
  [
    [91, 91],
    [100, 86],
    [108, 87],
  ],
  [
    [92, 103],
    [99, 100],
  ],
];
const nose: Outline = [
  [167, 85],
  [171, 80],
  [178, 78.5],
  [185, 80],
  [188, 85],
  [184, 91],
  [178, 95],
  [171, 92],
];
const teeth: Outline = [
  [170, 105],
  [178, 103],
  [187, 104],
  [186, 111],
  [184.5, 116],
  [178, 117.5],
  [172, 116.5],
  [170.5, 111],
];
const toothRoot: Point = [178, 104];

const ears = {
  left: {
    pivot: [106, 70],
    side: 1,
    tone: "furLight",
    outer: [
      [90, 78],
      [82, 62],
      [86, 47],
      [99, 40],
      [112, 45],
      [117, 58],
      [106, 78],
    ],
    inner: [
      [93, 69],
      [90, 59],
      [96, 52],
      [105, 53],
      [110, 61],
      [104, 72],
    ],
  },
  right: {
    pivot: [190, 56],
    side: -1,
    tone: "fur",
    outer: [
      [176, 44],
      [184, 34],
      [196, 32],
      [205, 41],
      [207, 54],
      [200, 67],
      [188, 56],
    ],
    inner: [
      [188, 46],
      [194, 41],
      [200, 47],
      [199, 58],
      [193, 54],
    ],
  },
} as const;

const twitchRound = 1.7;
const twitchLength = 0.35;

const twitchAt = (time: number) => {
  const at = time % twitchRound;
  const isTwitching =
    noise(Math.floor(time / twitchRound)) > 0.72 && at < twitchLength;
  return isTwitching ? Math.sin((at / twitchLength) * Math.PI) * 0.13 : 0;
};

const drawEars = (ink: Ink, { figure, look, space }: Scene) => {
  const place = space.face(-0.45);
  const twitch = twitchAt(figure.time);
  for (const [name, { pivot, side, tone, outer, inner }] of Object.entries(
    ears
  )) {
    const turn = side * figure.pose.ears + (side > 0 ? twitch : twitch * -0.6);
    const placed = (points: Outline) =>
      points.map((point) =>
        place(rotated(scaled(point, pivot, look.body.ears), pivot, turn))
      );
    ink.shape(`${name}Ear`, placed(outer), { tone });
    ink.fill(`${name}EarInner`, placed(inner), { tone: "ear" });
  }
};

const drawSkull = (ink: Ink, { figure: { pose }, space }: Scene) => {
  const { head, face } = space;
  const skin = face(0.75);
  const jaw = Math.max(0, pose.open) * 2.5;
  const outline = skull.map(([x, y]) =>
    head([x, y + (y > 110 ? jaw * Math.exp(-(((x - 178) / 30) ** 2)) : 0)])
  );
  const muzzle: Place = ([x, y]) => {
    const puff = clamp(pose.smile) * 1.6 * Math.exp(-(((y - 94) / 12) ** 2));
    return skin([x, y - puff + (y > 118 ? jaw : 0)]);
  };
  ink.fill("head", outline, { tone: "fur" });
  ink.shade("cheek", cheek.map(head), outline);
  ink.fill("mask", mask.map(muzzle), { tone: "creamShade", clip: outline });
  ink.fill("maskLight", maskLight.map(muzzle), {
    tone: "cream",
    clip: outline,
  });
  ink.line("head", outline, { closed: true });
  for (const [index, tuft] of tufts.entries()) {
    ink.line(`tuft${index}`, tuft.map(face(0.3)), {
      weight: 0.62,
      tone: "furLine",
    });
  }
  const hair = lock.map(face(0.1));
  ink.fill("lock", hair, { tone: "lock" });
  ink.line("lock", hair.slice(0, 10), { weight: 0.95 });
};

const drawBrows = (ink: Ink, { figure: { pose }, look, space }: Scene) => {
  const place = space.face();
  const above = look.body.eyes - 1;
  const raised = (points: Outline, height: number) =>
    points.map(([x, y]) => place([x, y - height]));
  const brow = { tone: "brow", isFace: true };
  ink.line(
    "browLeft",
    raised(
      [
        [129, 67],
        [135, 58],
        [144, 55],
        [153, 61],
      ],
      pose.browLeft + above * 14
    ),
    { ...brow, weight: 1.05 }
  );
  ink.line(
    "browRight",
    raised(
      [
        [182, 58],
        [188, 52],
        [195, 55],
      ],
      pose.browRight + above * 11
    ),
    brow
  );
};

const drawOpenMouth = (ink: Ink, open: number, mouth: Place) => {
  const drop = open * 19;
  const side = Math.max(0, open - 1) * 6;
  const shape: Outline = [
    [164 + side, 106],
    [178, 103],
    [191 - side, 102],
    [190, 104 + drop * 0.62],
    [184, 105 + drop * 0.95],
    [177, 106 + drop],
    [170, 105 + drop * 0.95],
    [165, 105 + drop * 0.62],
  ];
  const cave = shape.map(mouth);
  ink.shape("mouth", cave, { tone: "mouth", weight: 0.72, isFace: true });
  if (open > 0.3) {
    ink.fill(
      "tongue",
      oval([177.5, 105 + drop * 0.92], { rx: 9, ry: drop * 0.3 }).map(mouth),
      { tone: "tongue", clip: cave }
    );
  }
};

export const drawTeeth = (ink: Ink, key: string, { look, space }: Scene) => {
  const mouth = space.face(1.12);
  const place: Place = (point) =>
    mouth(scaled(point, toothRoot, look.body.teeth));
  ink.shape(`teeth${key}`, teeth.map(place), {
    tone: "tooth",
    weight: 0.62,
    isFace: true,
  });
  const gap: Outline = [
    [178.4, 104],
    [178, 116],
  ];
  ink.line(`gap${key}`, gap.map(place), { weight: 0.4, tone: "toothLine" });
};

const drawMouth = (ink: Ink, scene: Scene) => {
  const {
    figure: { pose },
    look,
    space,
  } = scene;
  const mouth = space.face(1.12);
  const smile = clamp(pose.smile + look.body.smile, -0.6, 1.25);
  const lips: Outline = [
    [156 - smile, 101 - smile * 2.4],
    [161, 106],
    [170, 107],
    [179, 102],
    [187, 104],
    [193 + smile * 0.6, 98 - smile * 2.2],
  ];
  const philtrum: Outline = [
    [179, 93],
    [179, 102],
  ];
  if (pose.open > 0.04) {
    drawOpenMouth(ink, pose.open, mouth);
  }
  ink.line("lips", lips.map(mouth), { weight: 0.82, isFace: true });
  drawTeeth(ink, "", scene);
  ink.line("philtrum", philtrum.map(mouth), { weight: 0.75, isFace: true });
};

const drawNose = (ink: Ink, { space }: Scene) => {
  const place = space.face(1.4);
  ink.shape("nose", nose.map(place), {
    tone: "nose",
    weight: 0.62,
    isFace: true,
  });
  ink.fill(
    "noseShine",
    oval([182, 83.4], { rx: 3.3, ry: 1.8, turn: 0.1, count: 8 }).map(place),
    { tone: "shine" }
  );
};

export const drawHead = (ink: Ink, scene: Scene) => {
  drawEars(ink, scene);
  drawSkull(ink, scene);
  drawBrows(ink, scene);
  drawEyes(ink, scene);
  drawMouth(ink, scene);
  drawNose(ink, scene);
};
