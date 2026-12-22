import { clamp, inkedLine, pathOf, round } from "./curves";
import type { Outline } from "./curves";
import type { Fill, Ink, Line, Shape } from "./ink";
import type { Look } from "./looks";

export type Mark = Readonly<Record<string, string | number | undefined>>;

export interface Drawing {
  clips: readonly string[];
  marks: readonly Mark[];
}

const thinnestTonedLine = 3.6;

const stopsOf = (from: string, to: string) =>
  `<stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/>`;

export const paintsOf = ({ print }: Look, id: string) => {
  const gradients = Object.entries(print.colors)
    .filter(([, color]) => Array.isArray(color))
    .map(
      ([tone, [from, to]]) =>
        `<linearGradient id="${id}-${tone}" x1=".7" y1="0" x2=".25" y2="1">${stopsOf(from, to)}</linearGradient>`
    )
    .join("");
  const glow = String(print.colors.glow);
  return `${gradients}<radialGradient id="${id}-glow"><stop stop-color="${glow}"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient><filter id="${id}-blur" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4"/></filter>`;
};

export class VectorInk implements Ink {
  private readonly look: Look;
  private readonly id: string;
  private readonly thickness: number;
  private readonly marks: Mark[] = [];
  private readonly clips: string[] = [];
  private readonly clipOf = new Map<Outline, string>();

  constructor(look: Look, id: string, thickness = 1) {
    this.look = look;
    this.id = id;
    this.thickness = thickness;
  }

  get drawing(): Drawing {
    return { clips: this.clips, marks: this.marks };
  }

  fill(_key: string, points: Outline, { tone, clip, alpha, sharp }: Fill) {
    this.mark(pathOf(points, true, sharp), {
      fill: this.tone(tone),
      opacity: alpha === undefined ? undefined : round(clamp(alpha)),
      "clip-path": this.clip(clip),
    });
  }

  line(_key: string, points: Outline, line: Line = {}) {
    const { weight = 1, tone, closed = false, clip, isFace, alpha } = line;
    const { print } = this.look;
    const shared = {
      opacity: alpha === undefined ? undefined : round(clamp(alpha)),
      "clip-path": this.clip(clip),
    };
    const base = isFace ? print.face : print.line;
    if (tone || line.sharp) {
      const width = isFace || !tone ? base : Math.max(base, thinnestTonedLine);
      this.mark(pathOf(points, closed, line.sharp), {
        stroke: tone ? this.tone(tone) : print.colors.ink,
        "stroke-width": round(width * weight * this.thickness),
        ...shared,
      });
      return;
    }
    const color = String(isFace ? print.colors.faceInk : print.colors.ink);
    const rings = inkedLine(points, {
      closed,
      width: base * weight * this.thickness,
      contrast: print.contrast,
    });
    this.mark(rings.map((ring) => pathOf(ring, true, true)).join(""), {
      fill: color,
      "fill-rule": "evenodd",
      stroke: color,
      "stroke-width": 0.6,
      ...shared,
    });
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

  halo(_key: string, shapes: readonly Outline[]) {
    this.mark(shapes.map((points) => pathOf(points, true)).join(""), {
      stroke: this.look.print.colors.ink,
      "stroke-width": round(this.look.print.line * 1.72 * this.thickness),
    });
  }

  fills(_key: string, shapes: readonly Outline[], { tone, alpha }: Fill) {
    this.mark(shapes.map((points) => pathOf(points, true)).join(""), {
      fill: this.tone(tone),
      opacity: alpha === undefined ? undefined : round(alpha),
    });
  }

  shade(_key: string, points: Outline, clip: Outline) {
    const { print } = this.look;
    this.mark(pathOf(points, true), {
      fill: print.colors.shade,
      opacity: print.shade,
      "clip-path": this.clip(clip),
      filter: print.isBlurred ? `url(#${this.id}-blur)` : undefined,
    });
  }

  private mark(d: string, attributes: Record<string, unknown>) {
    this.marks.push({ d, fill: "none", ...attributes } as Mark);
  }

  private tone(name: string) {
    const color = this.look.print.colors[name];
    if (name === "accent") {
      return "currentColor";
    }
    return Array.isArray(color) || name === "glow"
      ? `url(#${this.id}-${name})`
      : color;
  }

  private clip(points?: Outline) {
    if (!points) {
      return;
    }
    const known = this.clipOf.get(points);
    if (known) {
      return known;
    }
    const reference = `url(#${this.id}-clip${this.clips.length})`;
    this.clips.push(pathOf(points, true));
    this.clipOf.set(points, reference);
    return reference;
  }
}
