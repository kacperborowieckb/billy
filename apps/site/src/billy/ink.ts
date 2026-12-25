import type { Outline } from "./curves";

export interface Paint {
  clip?: Outline;
  alpha?: number;
  sharp?: boolean;
}

export interface Fill extends Paint {
  tone: string;
}

export interface Line extends Paint {
  weight?: number;
  tone?: string;
  closed?: boolean;
  isFace?: boolean;
}

export type Shape = Fill & Omit<Line, "tone" | "closed">;

export interface Ink {
  fill: (key: string, points: Outline, fill: Fill) => void;
  line: (key: string, points: Outline, line?: Line) => void;
  shape: (key: string, points: Outline, shape: Shape) => void;
  shade: (key: string, points: Outline, clip: Outline) => void;
  halo: (key: string, shapes: readonly Outline[]) => void;
  fills: (key: string, shapes: readonly Outline[], fill: Fill) => void;
}
