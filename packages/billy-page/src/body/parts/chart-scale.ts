export interface ChartScale {
  readonly ticks: readonly number[];
  readonly heightOf: (value: number) => number;
}

const wantedSteps = 3;

const niceStep = (span: number) => {
  const rough = span / wantedSteps;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const factor = [1, 2, 2.5, 5, 10].find(
    (candidate) => candidate * magnitude >= rough
  );
  return (factor ?? 10) * magnitude;
};

const cleanNumber = (value: number) => Number(value.toPrecision(12));

export const chartScale = (
  values: readonly number[],
  startsAtZero: boolean
): ChartScale => {
  const candidates =
    startsAtZero || values.length === 0 ? [0, ...values] : values;
  const low = Math.min(...candidates);
  const high = Math.max(...candidates);
  const step = niceStep(high === low ? Math.abs(high) || 1 : high - low);
  const first = Math.floor(low / step);
  const last = Math.max(Math.ceil(high / step), first + 1);
  const ticks = Array.from({ length: last - first + 1 }, (_, index) =>
    cleanNumber((first + index) * step)
  );
  const bottom = first * step;
  const span = (last - first) * step;
  return {
    ticks,
    heightOf: (value) => ((value - bottom) / span) * 100,
  };
};
