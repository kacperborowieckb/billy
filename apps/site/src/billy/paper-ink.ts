import { clamp, curvesOf, inkedLine, noise } from "./curves";
import type { Outline, Point } from "./curves";
import { standingPoint } from "./figure";
import type { Fill, Ink, Line, Shape } from "./ink";
import type { Sheet } from "./looks";
import type { Figure } from "./rig";
import { hatching } from "./textures";
import type { Hatching } from "./textures";

const viewLeft = -84;
const viewTop = -104;
const viewSize = 448;
const colorLinesAreWider = 1.45;
const paperTones = new Set(["white", "tooth", "bubble", "shine"]);
const flatTones = new Set(["eye", "nose", "ember", "iris"]);
const crayon: Hatching = {
  gap: 5.4,
  width: 5.2,
  alpha: 0.8,
  rough: 5,
  tint: 0.42,
};
const pencilShadow: Hatching = { gap: 6, width: 3.6, rough: 5 };
const shadeOf: Record<Sheet["kind"], Hatching> = {
  pen: { gap: 10, width: 2.1, rough: 3 },
  pencil: { gap: 7, width: 3, rough: 3 },
};
const penHatching: Record<string, Hatching> = {
  paw: { gap: 6.7, width: 2.3, rough: 2 },
  foot: { gap: 11, width: 2, rough: 2 },
  ear: { gap: 5.3, width: 2.6, rough: 2 },
  tongue: { gap: 6.1, width: 2.4, rough: 2 },
  wood: { gap: 14.3, width: 1.8, rough: 2 },
};
const outlinedByPen: Record<string, (points: Outline) => Outline> = {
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
  private readonly sheet: Sheet;
  private readonly textures = new Map<string, CanvasPattern | null>();
  private frame = 0;

  constructor(context: CanvasRenderingContext2D, sheet: Sheet) {
    this.context = context;
    this.sheet = sheet;
  }

  private get isPen() {
    return this.sheet.kind === "pen";
  }

  begin({ time, stride }: Figure) {
    const { context } = this;
    const { width } = context.canvas;
    const scale = width / viewSize;
    this.frame = Math.floor(time * this.sheet.redrawsPerSecond) % 97;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, width);
    context.setTransform(
      scale,
      0,
      0,
      scale,
      -viewLeft * scale,
      -viewTop * scale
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
    const outlined = this.isPen ? outlinedByPen[key] : undefined;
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
    if (this.isPen && tone === "creamLine") {
      return;
    }
    const { sheet, context } = this;
    const isColored = !this.isPen && tone !== undefined && tone !== "accent";
    const width =
      (isFace ? sheet.face : sheet.line) *
      weight *
      (isColored ? colorLinesAreWider : 1);
    const color = sheet.colors[tone ?? "ink"] ?? sheet.colors.ink;
    context.strokeStyle = color;
    context.fillStyle = color;
    this.within(clip, alpha, () =>
      this.stroke(this.shaken(key, points), width, { ...line, closed })
    );
    if (!(tone || isFace) && sheet.second > 0) {
      const again = this.shaken(`${key}Again`, points).map(([x, y]): Point => [
        x + 0.9,
        y - 0.8,
      ]);
      this.within(clip, alpha * sheet.second, () =>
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
    const { context, sheet } = this;
    this.within(undefined, 1, () => {
      context.strokeStyle = sheet.colors.ink;
      context.lineWidth = sheet.line * 2;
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
    this.within(clip, this.isPen ? 1 : 0.6, () => {
      this.context.beginPath();
      this.trace(points, true);
      this.hatch("shade", shadeOf[this.sheet.kind]);
    });
  }

  private stroke(
    points: Outline,
    width: number,
    { closed = false, sharp, tone }: Line
  ) {
    const { context, sheet } = this;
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
      contrast: sheet.contrast,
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
    const reach = this.sheet.rough * 2;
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

  private color(tone: string) {
    const { context, sheet, isPen } = this;
    if (tone === "shadow") {
      this.hatch("shadow", pencilShadow);
      return;
    }
    context.fillStyle = sheet.colors.paper;
    context.fill();
    const color = sheet.colors[tone];
    if (!color || paperTones.has(tone)) {
      return;
    }
    if (flatTones.has(tone)) {
      context.fillStyle = color;
      context.fill();
      return;
    }
    const texture = isPen ? penHatching[tone] : crayon;
    if (texture) {
      this.hatch(tone, texture);
    }
  }

  private hatch(tone: string, texture: Hatching) {
    const { context, sheet, textures } = this;
    if (!textures.has(tone)) {
      textures.set(
        tone,
        context.createPattern(hatching(sheet.colors[tone], texture), "repeat")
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
