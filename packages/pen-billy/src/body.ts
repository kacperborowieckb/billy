import type { Outline, Point } from "./curves";
import { clamp, lerp, morphed, oval, rotated, scaled } from "./curves";
import type { Ink } from "./ink";
import type { Look } from "./look";
import type { Figure } from "./rig";
import type { Place, Space } from "./space";
import { tailBase } from "./space";
import type { Stance } from "./stance";

const tail: Outline = [
  [42, 122],
  [64, 127],
  [80, 146],
  [90, 180],
  [98, 222],
  [82, 236],
  [56, 232],
  [30, 214],
  [15, 186],
  [12, 154],
  [22, 130],
];
const torsoSeated: Outline = [
  [114, 124],
  [99, 144],
  [82, 173],
  [70, 200],
  [71, 226],
  [86, 238],
  [140, 238],
  [198, 238],
  [211, 222],
  [211, 196],
  [207, 166],
  [196, 136],
  [150, 122],
];
const torsoShade: Outline = [
  [112, 124],
  [102, 136],
  [97, 148],
  [90, 162],
  [80, 176],
  [72, 192],
  [66, 212],
  [70, 232],
  [88, 240],
  [92, 214],
  [94, 190],
  [104, 166],
  [112, 146],
];
const belly: Outline = [
  [131, 141],
  [146, 148],
  [161, 156],
  [175, 148],
  [185, 141],
  [188, 158],
  [185, 184],
  [185, 210],
  [174, 231],
  [156, 236],
  [138, 232],
  [127, 208],
  [126, 182],
  [128, 158],
];
const bellyLight: Outline = [
  [142, 151],
  [152, 154],
  [161, 161],
  [172, 153],
  [180, 150],
  [179, 170],
  [177, 190],
  [170, 206],
  [156, 209],
  [143, 200],
  [138, 180],
  [138, 162],
];
const haunchLeft: Outline = [
  [92, 184],
  [106, 179],
  [119, 184],
  [130, 197],
  [133, 213],
  [128, 230],
  [104, 238],
  [84, 238],
  [73, 228],
  [71, 208],
  [79, 192],
];
const haunchLeftEdge: Outline = [
  [98, 181],
  [109, 180],
  [120, 185],
  [130, 197],
  [133, 210],
];
const haunchRight: Outline = [
  [206, 186],
  [212, 200],
  [212, 214],
  [206, 230],
  [188, 226],
  [178, 216],
  [183, 202],
  [194, 191],
];
const haunchRightEdge: Outline = [
  [204, 186],
  [194, 191],
  [184, 202],
];
const fluff: readonly Outline[] = [
  [
    [141, 214],
    [145, 219],
    [149, 213],
  ],
  [
    [153, 220],
    [157, 225],
    [161, 219],
  ],
  [
    [166, 212],
    [170, 217],
    [174, 211],
  ],
];
const thighHairs: readonly Outline[] = [
  [
    [84, 206],
    [82, 216],
  ],
  [
    [92, 210],
    [91, 219],
  ],
  [
    [203, 200],
    [204, 209],
  ],
];
const walkingTail: Point = [-4, -25];
const walkingTailSize = 0.84;
const weaveRows = Array.from({ length: 9 }, (_, index) => index);

export interface Scene {
  figure: Figure;
  look: Look;
  space: Space;
}

export const drawTail = (ink: Ink, { look, space, figure }: Scene) => {
  const { tail: turn, tailCurl } = figure.pose;
  const { crawl, hipsRise } = figure.stride;
  const size = look.body.tail * lerp(1, walkingTailSize, crawl);
  const place: Place = (raw) => {
    const point = scaled(raw, tailBase, size);
    const far =
      Math.hypot(point[0] - tailBase[0], point[1] - tailBase[1]) / 115;
    const [x, y] = rotated(point, tailBase, turn + tailCurl * far);
    return space.ground([
      x + walkingTail[0] * crawl,
      y + (walkingTail[1] - hipsRise) * crawl,
    ]);
  };
  const paddle = tail.map(place);
  const weave = { weight: 0.95, tone: "weave", clip: paddle };
  ink.fill("tail", paddle, { tone: "tail" });
  for (const row of weaveRows) {
    const rising: Outline = [
      [-60 + row * 25, 250],
      [-32 + row * 24.6, 212],
      [-4 + row * 24, 176],
      [30 + row * 23, 142],
      [66 + row * 22, 110],
    ];
    const falling: Outline = [
      [-96 + row * 25, 110],
      [-58 + row * 24.6, 142],
      [-22 + row * 24, 174],
      [6 + row * 24.4, 212],
      [30 + row * 25, 250],
    ];
    ink.line(`weaveA${row}`, rising.map(place), weave);
    ink.line(`weaveB${row}`, falling.map(place), weave);
  }
  ink.line("tail", paddle, { closed: true });
};

const drawHaunches = (
  ink: Ink,
  { space }: Scene,
  { clip, alpha }: { clip: Outline; alpha: number }
) => {
  ink.fill("haunchLeft", haunchLeft.map(space.body), {
    tone: "arm",
    clip,
    alpha,
  });
  ink.fill("haunchRight", haunchRight.map(space.body), {
    tone: "body",
    clip,
    alpha,
  });
  ink.line("haunchLeft", haunchLeftEdge.map(space.body), {
    weight: 0.95,
    alpha,
  });
  ink.line("haunchRight", haunchRightEdge.map(space.body), {
    weight: 0.95,
    alpha,
  });
  for (const [index, hair] of thighHairs.entries()) {
    ink.line(`hair${index}`, hair.map(space.body), {
      weight: 0.55,
      tone: "furLine",
      alpha,
    });
  }
};

const drawFluff = (ink: Ink, { space }: Scene, alpha: number) => {
  for (const [index, tuft] of fluff.entries()) {
    ink.line(`fluff${index}`, tuft.map(space.body), {
      weight: 0.5,
      tone: "creamLine",
      alpha,
    });
  }
};

export const drawTorso = (ink: Ink, scene: Scene, stance: Stance) => {
  const { space, figure } = scene;
  const { crawl } = figure.stride;
  const posed = (sitting: Outline, walking: Outline) =>
    morphed(sitting.map(space.body), walking, crawl);
  const torso = posed(torsoSeated, stance.torso);
  ink.fill("torso", torso, { tone: crawl > 0.5 ? "fur" : "body" });
  ink.shade("torsoShade", posed(torsoShade, stance.shade), torso);
  ink.fill("belly", posed(belly, stance.belly), {
    tone: "creamShade",
    clip: torso,
  });
  ink.fill("bellyLight", posed(bellyLight, stance.bellyLight), {
    tone: "creamLight",
    clip: torso,
  });
  ink.line("torso", torso, { closed: true });
  const alpha = 1 - crawl * 2;
  if (alpha > 0) {
    drawFluff(ink, scene, alpha);
    drawHaunches(ink, scene, { clip: torso, alpha });
  }
};

export const drawShadow = (ink: Ink, { figure }: Scene) => {
  const { crawl, air } = figure.stride;
  const height = clamp(figure.pose.lift + air, 0, 60);
  const width = lerp(100, 96, crawl) - height * 0.8;
  ink.fill("shadow", oval([lerp(150, 159, crawl), 240], { rx: width, ry: 8 }), {
    tone: "shadow",
    alpha: 0.2 * (1 - clamp(figure.pose.leap)),
  });
};
