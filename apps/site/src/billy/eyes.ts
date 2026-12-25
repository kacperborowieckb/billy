import type { Scene } from "./body";
import type { Outline, Point } from "./curves";
import { clamp, lerp, oval } from "./curves";
import type { Ink } from "./ink";
import type { Place } from "./space";

interface Eye {
  key: string;
  center: Point;
  size: Point;
  inward: 1 | -1;
}

const eyes: readonly Eye[] = [
  { key: "eyeLeft", center: [143, 82], size: [11.3, 14.2], inward: 1 },
  { key: "eyeRight", center: [193, 74], size: [8.2, 11.2], inward: -1 },
];

const drawPupil = (
  ink: Ink,
  { eye, opening, place }: { eye: Eye; opening: Outline; place: Place },
  { gazeX, gazeY }: { gazeX: number; gazeY: number }
) => {
  const { key, center, size, inward } = eye;
  const [rx, ry] = size;
  const x = center[0] + gazeX * rx * 0.24 + inward * rx * 0.12;
  const y = center[1] + gazeY * ry * 0.18;
  const spots: readonly (readonly [string, Outline, string])[] = [
    ["Iris", oval([x, y], { rx: rx * 0.84, ry: ry * 0.93 }), "eye"],
    [
      "Glow",
      oval([x + 0.5, y + ry * 0.52], { rx: rx * 0.5, ry: ry * 0.32 }),
      "iris",
    ],
    [
      "Ember",
      oval([x + 1.2, y + ry * 0.6], { rx: rx * 0.22, ry: ry * 0.14 }),
      "ember",
    ],
    [
      "Shine",
      oval([x + rx * 0.28, y - ry * 0.4], {
        rx: rx * 0.32,
        ry: ry * 0.24,
        turn: 0.35,
      }),
      "white",
    ],
    [
      "Glint",
      oval([x - rx * 0.3, y + ry * 0.12], { rx: rx * 0.12, ry: ry * 0.09 }),
      "white",
    ],
  ];
  ink.fill(`${key}White`, opening, { tone: "white" });
  for (const [name, spot, tone] of spots) {
    ink.fill(`${key}${name}`, spot.map(place), { tone, clip: opening });
  }
};

const lidSteps = Array.from(
  { length: 9 },
  (_, index) => -Math.cos((index / 8) * Math.PI)
);

const drawEye = (
  ink: Ink,
  eye: Eye,
  { figure: { pose, blink }, space }: Scene
) => {
  const {
    key,
    center: [cx, cy],
    size: [rx, ry],
  } = eye;
  const place = space.face();
  const lid = clamp(Math.max(pose.lid, pose.happy, blink));
  const isBlinking = blink > pose.happy && blink > 0.4;
  const glad = isBlinking ? 0 : clamp(pose.happy);
  const rim = (sign: 1 | -1) =>
    lidSteps.map((x) => {
      const arc = Math.sqrt(Math.max(0, 1 - x * x));
      const closed = lerp(
        ry * 0.3 + arc * ry * 0.24,
        ry * 0.34 - arc * ry * 0.72,
        glad
      );
      return place([
        cx + x * rx * (1 + lid * 0.1),
        cy + lerp(sign * arc * ry, closed, lid),
      ]);
    });
  const upper = rim(-1);
  const lower = rim(1);
  if (lid < 0.93) {
    const opening = [...upper, ...lower.slice(1, -1).toReversed()];
    drawPupil(ink, { eye, opening, place }, pose);
    ink.line(`${key}Lower`, lower, { weight: 0.6, isFace: true });
  }
  ink.line(`${key}Upper`, upper, {
    weight: lerp(0.95, 1.12, lid),
    isFace: true,
  });
};

export const drawEyes = (ink: Ink, scene: Scene) => {
  for (const eye of eyes) {
    drawEye(ink, eye, scene);
  }
};
