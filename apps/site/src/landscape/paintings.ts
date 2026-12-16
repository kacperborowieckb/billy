export interface Painting {
  name: string;
  focus: readonly [x: number, y: number];
  narrowFocus?: readonly [x: number, y: number];
  chimney?: readonly [x: number, y: number];
  zoom?: number;
}

export const paintings = {
  river: { name: "river", focus: [0.5, 1], chimney: [0.928, 0.541] },
  cabin: {
    name: "river",
    focus: [1, 0.54],
    chimney: [0.928, 0.541],
    zoom: 1.9,
  },
  lake: { name: "lake", focus: [0.5, 0.3], narrowFocus: [0.08, 1] },
  meadow: { name: "meadow", focus: [0.5, 1], narrowFocus: [0.96, 1] },
  pines: { name: "pines", focus: [0.5, 1], narrowFocus: [0.1, 1] },
  night: {
    name: "night",
    focus: [0.75, 1],
    narrowFocus: [0.92, 1],
    chimney: [0.9, 0.719],
  },
} as const satisfies Record<string, Painting>;
