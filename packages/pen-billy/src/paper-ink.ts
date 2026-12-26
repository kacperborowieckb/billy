import { clamp, curvesOf, inkedLine, noise } from "./curves";
import type { Outline, Point } from "./curves";
import { standingPoint } from "./figure";
import type { Fill, Ink, Line, Shape } from "./ink";
import type { Pens } from "./look";
import type { Figure } from "./rig";
import { hatching } from "./textures";
import type { Hatching } from "./textures";
import { view } from "./view";

const contrast = 0.3;
const roughness = 0.6;
const secondStroke = 0.35;
export const redrawsPerSecond = 5;
const faceLineIsWider = 1.05;
const accentTones = new Set(["accent", "tongue", "canopy"]);
const solidTones = new Set(["eye", "nose"]);
const shadowHatching: Hatching = { gap: 6, width: 3.6, rough: 5 };
const shadeHatching: Hatching = { gap: 10, width: 2.1, rough: 3 };
const hatchings: Record<string, Hatching> = {
  paw: { gap: 6.7, width: 2.3, rough: 2 },
  foot: { gap: 11, width: 2, rough: 2 },
  ear: { gap: 5.3, width: 2.6, rough: 2 },
  tongue: { gap: 6.1, width: 2.4, rough: 2 },
  wood: { gap: 14.3, width: 1.8, rough: 2 },
  steel: { gap: 9, width: 2.1, rough: 2 },
  canopy: { gap: 6.4, width: 2.6, rough: 2 },
};
const outlinedOnly: Record<string, (points: Outline) => Outline> = {
  mask: (points) => [...points.slice(12), ...points.slice(0, 3)],
  belly: (points) => points.slice(0, 5),
  maskLight: () => [],
  bellyLight: () => [],
};

const seedOf = (key: string) => {
  let seed = 0;
  for (const letter of key) {
    seed = (seed * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
  }
  return seed;
};

export class PaperInk implements Ink {
  private readonly context: CanvasRenderingContext2D;
  private readonly pens: Pens;
  private readonly lineWidth: number;
  private readonly textures = new Map<string, CanvasPattern | null>();
  private frame = 0;

  constructor(
    context: CanvasRenderingContext2D,
    pens: Pens,
    lineWidth: number
  ) {
    this.context = context;
    this.pens = pens;
    this.lineWidth = lineWidth;
  }

  begin({ time, stride }: Figure) {
    const { context } = this;
    const { width } = context.canvas;
    const scale = width / view.size;
    this.frame = Math.floor(time * redrawsPerSecond) % 97;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, width);
    context.setTransform(
      scale,
      0,
      0,
      scale,
      -view.left * scale,
      -view.top * scale
    );
    context.translate(standingPoint.x, standingPoint.y);
    context.scale(stride.size, stride.size);
    context.translate(-standingPoint.x, -standingPoint.y);
    context.lineCap = "round";
    context.lineJoin = "round";
  }

  fill(key: string, points: Outline, { tone, clip, alpha = 1, sharp }: Fill) {
    if (tone === "glow") {
      return;
    }
    const outlined = outlinedOnly[key];
    if (outlined) {
      const edge = outlined(points);
      if (edge.length > 0) {
        this.line(`${key}Edge`, edge, { weight: 0.72, clip });
      }
      return;
    }
    this.within(clip, alpha, () => {
      const shape = tone === "shadow" ? points : this.shaken(key, points);
      this.context.beginPath();
      this.trace(shape, true, sharp);
      this.color(tone);
    });
  }

  line(key: string, points: Outline, line: Line = {}) {
    const { weight = 1, tone, closed = false, clip, isFace, alpha = 1 } = line;
    if (tone === "creamLine") {
      return;
    }
    const { context, lineWidth } = this;
    const width = lineWidth * weight * (isFace ? faceLineIsWider : 1);
    const color = this.penOf(tone);
    context.strokeStyle = color;
    context.fillStyle = color;
    this.within(clip, alpha, () =>
      this.stroke(this.shaken(key, points), width, { ...line, closed })
    );
    if (!(tone || isFace)) {
      const again = this.shaken(`${key}Again`, points).map(([x, y]): Point => [
        x + 0.9,
        y - 0.8,
      ]);
      this.within(clip, alpha * secondStroke, () =>
        this.stroke(again, width * 0.6, { ...line, closed })
      );
    }
  }

  shape(key: string, points: Outline, { tone, clip, ...line }: Shape) {
    this.fill(key, points, {
      tone,
      clip,
      alpha: line.alpha,
      sharp: line.sharp,
    });
    this.line(key, points, { ...line, clip, closed: true });
  }

  halo(key: string, shapes: readonly Outline[]) {
    const { context, pens, lineWidth } = this;
    this.within(undefined, 1, () => {
      context.strokeStyle = pens.ink;
      context.lineWidth = lineWidth * 2;
      this.traceAll(key, shapes);
      context.stroke();
    });
  }

  fills(key: string, shapes: readonly Outline[], { tone, alpha = 1 }: Fill) {
    this.within(undefined, alpha, () => {
      this.traceAll(key, shapes);
      this.color(tone);
    });
  }

  shade(_key: string, points: Outline, clip: Outline) {
    this.within(clip, 1, () => {
      this.context.beginPath();
      this.trace(points, true);
      this.hatch("shade", shadeHatching);
    });
  }

  private stroke(
    points: Outline,
    width: number,
    { closed = false, sharp, tone }: Line
  ) {
    const { context } = this;
    context.beginPath();
    if (tone || sharp) {
      context.lineWidth = width;
      this.trace(points, closed, sharp);
      context.stroke();
      return;
    }
    for (const ring of inkedLine(points, {
      closed,
      width,
      contrast,
    })) {
      this.trace(ring, true, true);
    }
    context.fill("evenodd");
  }

  private within(clip: Outline | undefined, alpha: number, paint: () => void) {
    const { context } = this;
    context.save();
    if (clip) {
      context.beginPath();
      this.trace(clip, true);
      context.clip();
    }
    context.globalAlpha = clamp(alpha);
    paint();
    context.restore();
  }

  private shaken(key: string, points: Outline): Outline {
    const seed = seedOf(key);
    const reach = roughness * 2;
    return points.map(([x, y], index) => [
      x + (noise(seed + index + this.frame * 13) - 0.5) * reach,
      y + (noise(seed + index * 3 + this.frame * 7) - 0.5) * reach,
    ]);
  }

  private traceAll(key: string, shapes: readonly Outline[]) {
    this.context.beginPath();
    for (const [index, points] of shapes.entries()) {
      this.trace(this.shaken(`${key}${index}`, points), true);
    }
  }

  private trace(points: Outline, closed: boolean, sharp = false) {
    const { context } = this;
    context.moveTo(...points[0]);
    if (sharp) {
      for (const point of points.slice(1)) {
        context.lineTo(...point);
      }
    } else {
      for (const step of curvesOf(points, closed)) {
        context.bezierCurveTo(...step);
      }
    }
    if (closed) {
      context.closePath();
    }
  }

  private penOf(tone?: string) {
    return tone && accentTones.has(tone) ? this.pens.accent : this.pens.ink;
  }

  private color(tone: string) {
    const { context, pens } = this;
    if (tone === "shadow") {
      this.hatch("shadow", shadowHatching);
      return;
    }
    context.fillStyle = pens.paper;
    context.fill();
    if (solidTones.has(tone)) {
      context.fillStyle = pens.ink;
      context.fill();
      return;
    }
    const texture = hatchings[tone];
    if (texture) {
      this.hatch(tone, texture);
    }
  }

  private hatch(tone: string, texture: Hatching) {
    const { context, textures } = this;
    if (!textures.has(tone)) {
      textures.set(
        tone,
        context.createPattern(hatching(this.penOf(tone), texture), "repeat")
      );
    }
    const pattern = textures.get(tone);
    if (pattern) {
      pattern.setTransform(
        new DOMMatrix()
          .translateSelf((this.frame % 3) * 1.3, (this.frame % 2) * 1.7)
          .scaleSelf(0.5)
      );
      context.fillStyle = pattern;
      context.fill();
    }
  }
}
