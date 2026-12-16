export const springs = {
  pointer: { stiffness: 120, damping: 18, mass: 0.6 },
  body: { stiffness: 210, damping: 17, mass: 0.7 },
  scroll: { stiffness: 170, damping: 34, restDelta: 0.0004 },
  settle: { type: "spring", duration: 0.55, bounce: 0.18 },
} as const;

export const enterEasing = [0.23, 1, 0.32, 1] as const;
