const stepInViewports = 1.25;
const walkStepInViewports = 1.1;
const catchUpPerSecond = 14;
const steadyShare = 0.6;

const unit = (value: number) => Math.max(0, Math.min(1, value));

export const eased = (from: number, to: number, value: number) => {
  const share = unit((value - from) / (to - from));
  return share * share * (3 - 2 * share);
};

export const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;

export const arrivalAt = (share: number) => eased(0.08, 0.92, share);

export const walkAt = (share: number) =>
  mix(arrivalAt(share), share, steadyShare);

export const catchUp = (gap: number, delta: number) =>
  gap * (1 - Math.exp((-delta / 1000) * catchUpPerSecond));

interface Walk {
  places: readonly number[];
  usualGap: number;
  usualLeg: number;
}

const legsOf = ({ places, usualGap, usualLeg }: Walk): readonly number[] =>
  places
    .slice(1)
    .map(
      (place, index) =>
        (usualLeg * (1 + (place - (places[index] ?? place)) / usualGap)) / 2
    );

export const totalOf = (legs: readonly number[]) =>
  legs.reduce((sum, leg) => sum + leg, 0);

export const stepAlong = (legs: readonly number[], travelled: number) => {
  let left = Math.max(0, travelled);
  for (const [index, leg] of legs.entries()) {
    if (left < leg) {
      return index + left / leg;
    }
    left -= leg;
  }
  return legs.length;
};

export const journeyLegs = (turns: readonly number[]) => [
  ...legsOf({ places: turns, usualGap: 1 / 8, usualLeg: stepInViewports }),
  stepInViewports,
];

export const walkLegs = (spots: readonly number[]) =>
  legsOf({ places: spots, usualGap: 1, usualLeg: walkStepInViewports });
