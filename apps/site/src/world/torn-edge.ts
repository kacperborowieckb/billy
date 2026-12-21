const width = 1440;
const step = 7;

export const tornEdge = (seed: number) => {
  let state = seed;
  const random = () => {
    state = (state * 16_807) % 2_147_483_647;
    return state / 2_147_483_647;
  };
  const points = Array.from({ length: width / step + 2 }, (_, index) => {
    const x = index * step;
    const wave =
      Math.sin(x / 170 + seed) * 9 +
      Math.sin(x / 61 + seed * 2) * 4 +
      Math.sin(x / 23 + seed * 3) * 1.6;
    const y = 27 + wave + (random() - 0.5) * 4;
    const rim = 7 + Math.sin(x / 47 + seed) * 3 + random() * 4;
    return { x, y, rim };
  });
  const line = (shift: number) =>
    `M0 ${points[0]?.y.toFixed(1)}L${points
      .map(({ x, y, rim }) => `${x} ${(y + rim * shift).toFixed(1)}`)
      .join("L")}`;
  return { page: line(0), rim: line(1) };
};
