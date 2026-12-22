import { gnawBite, gnawRound } from "./acts";
import { armOf, pawOf } from "./arms";
import type { Scene } from "./body";
import type { Outline, Point } from "./curves";
import { clamp, fullTurn, lerp, noise, oval, rotated } from "./curves";
import type { Ink } from "./ink";

const mouthPlace: Point = [177, 118];
const chipSeconds = 0.8;
const chips = [0, 1, 2, 3, 4, 5] as const;
const grains = [
  [0.24, -0.3],
  [0.4, 0.4],
  [0.62, -0.1],
  [0.8, 0.35],
  [0.88, -0.45],
] as const;

export const drawLog = (ink: Ink, { figure, space }: Scene) => {
  const drop = (1 - clamp(figure.pose.log)) * 130;
  const top = space.body(space.headShape(mouthPlace));
  const at = (along: number, across: number): Point => [
    lerp(top[0], 151, along) + across * 11.5,
    lerp(top[1], 231, along) + across * 2.6 + drop,
  ];
  const side = (across: number): Outline =>
    [0, 0.33, 0.66, 1].map((along) =>
      at(along, across * (1 + Math.sin(along * 9) * 0.04))
    );
  const bark = [...side(-1), ...side(1).toReversed()];
  const edge = { weight: 0.95 };
  ink.fill("log", bark, { tone: "wood" });
  ink.shade("logShade", [...side(1), ...side(0.3).toReversed()], bark);
  for (const [index, [along, across]] of grains.entries()) {
    ink.line(
      `grain${index}`,
      [at(along, across), at(along + 0.07, across * 0.9)],
      { weight: 0.55, tone: "grain" }
    );
  }
  ink.line("logLeft", side(-1), edge);
  ink.line("logRight", side(1), edge);
  ink.line("logEnd", [at(1, -1), at(1.03, 0), at(1, 1)], edge);
  const cut: readonly Point[] = [
    [-0.03, -1],
    [0.02, -0.5],
    [-0.02, 0],
    [0.03, 0.4],
    [-0.02, 1],
    [0.06, 0.9],
    [0.09, 0],
    [0.06, -0.9],
  ];
  ink.shape(
    "logCut",
    cut.map(([along, across]) => at(along, across)),
    {
      tone: "woodCut",
      weight: 0.7,
    }
  );
};

export const drawChips = (ink: Ink, { figure, space }: Scene) => {
  const { since, mood } = figure;
  if (mood !== "gnaw" || since < 0.3) {
    return;
  }
  const crown = space.body(space.headShape(mouthPlace));
  for (const index of chips) {
    const late = index / chips.length;
    const born = (Math.floor(since / chipSeconds - late) + late) * chipSeconds;
    const age = (since - born) / chipSeconds;
    if (born % gnawRound > gnawBite || age < 0 || age > 1) {
      continue;
    }
    const side = index % 2 ? 1 : -1;
    const center: Point = [
      crown[0] + side * (13 + age * (20 + noise(index + born) * 46)),
      crown[1] - Math.sin(age * 2.5) * 26 + age * age * 96,
    ];
    const chip: Outline = [
      [-4, -2.4],
      [4, -2.4],
      [4, 2.4],
      [-4, 2.4],
    ];
    ink.shape(
      `chip${index}`,
      chip.map(([x, y]) =>
        rotated([center[0] + x, center[1] + y], center, age * 7 * side + index)
      ),
      { tone: "woodCut", weight: 0.36, alpha: 1 - age ** 3, sharp: true }
    );
  }
};

export const drawStar = (ink: Ink, scene: Scene) => {
  const size = 18 * Math.max(0, scene.figure.pose.star);
  if (size < 0.4) {
    return;
  }
  const { tip } = pawOf(armOf("right", scene));
  const center: Point = [tip[0], tip[1] - 4];
  const turn = Math.sin(scene.figure.time * 4) * 0.12;
  const star = Array.from({ length: 10 }, (_, index): Point => {
    const angle = turn - fullTurn / 4 + (index * fullTurn) / 10;
    const reach = index % 2 ? size * 0.52 : size;
    return [
      center[0] + Math.cos(angle) * reach,
      center[1] + Math.sin(angle) * reach,
    ];
  });
  ink.fill("glow", oval(center, { rx: size * 2.1 }), { tone: "glow" });
  ink.shape("star", star, { tone: "star", sharp: true });
};

const drawGreeting = (ink: Ink, { figure: { pose, since } }: Scene) => {
  const rays: readonly Outline[] = [
    [
      [262, 84],
      [270, 77],
    ],
    [
      [268, 102],
      [278, 101],
    ],
    [
      [247, 72],
      [250, 62],
    ],
  ];
  for (const [index, ray] of rays.entries()) {
    ink.line(`greet${index}`, ray, {
      weight: 0.85,
      alpha: pose.greeting * (0.5 + Math.sin(since * 10.5 + index) * 0.4),
      tone: "accent",
    });
  }
};

const drawThought = (ink: Ink, { figure: { pose, time } }: Scene) => {
  const bubbles = [
    [230, 44, 4],
    [243, 28, 6.5],
    [262, 8, 10],
  ] as const;
  for (const [index, [x, y, size]] of bubbles.entries()) {
    const rise = Math.max(0, Math.sin(time * 4 - index * 0.8)) * 5;
    ink.shape(
      `thought${index}`,
      oval([x, y - rise], { rx: size * pose.thought }),
      { tone: "bubble", weight: 0.7 }
    );
  }
};

const drawDream = (ink: Ink, { figure: { pose, time } }: Scene) => {
  for (const index of [0, 1, 2]) {
    const share = (time * 0.3 + index / 3) % 1;
    const size = 4 + share * 5;
    const x = 226 + share * 40 + Math.sin(share * 9) * 4;
    const y = 60 - share * 74;
    ink.line(
      `dream${index}`,
      [
        [x - size, y - size],
        [x + size, y - size],
        [x - size, y + size],
        [x + size, y + size],
      ],
      {
        weight: 0.85,
        alpha: Math.sin(share * Math.PI) * pose.dream,
        tone: "accent",
        sharp: true,
      }
    );
  }
};

export const drawSigns = (ink: Ink, scene: Scene) => {
  const { greeting, thought, dream } = scene.figure.pose;
  if (greeting > 0.05) {
    drawGreeting(ink, scene);
  }
  if (thought > 0.05) {
    drawThought(ink, scene);
  }
  if (dream > 0.05) {
    drawDream(ink, scene);
  }
};
