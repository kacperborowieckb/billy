import { Option } from "effect";

type Dimension = "length" | "mass" | "time" | "volume";

interface UnitScale {
  readonly dimension: Dimension;
  readonly toBase: number;
}

const unitScales: Readonly<Record<string, UnitScale>> = {
  m: { dimension: "length", toBase: 1 },
  km: { dimension: "length", toBase: 1000 },
  mi: { dimension: "length", toBase: 1609.344 },
  g: { dimension: "mass", toBase: 1 },
  kg: { dimension: "mass", toBase: 1000 },
  lb: { dimension: "mass", toBase: 453.59237 },
  s: { dimension: "time", toBase: 1 },
  min: { dimension: "time", toBase: 60 },
  h: { dimension: "time", toBase: 3600 },
  ml: { dimension: "volume", toBase: 1 },
  l: { dimension: "volume", toBase: 1000 },
};

export const knownUnits = Object.keys(unitScales);

export const durationUnit = "min";

const unitKeyOf = (unit: string) => unit.trim().toLowerCase();

export const isSameUnit = (first: string, second: string) =>
  unitKeyOf(first) === unitKeyOf(second);

const scaleOf = (unit: string) =>
  Option.fromNullishOr(unitScales[unitKeyOf(unit)]);

export const isTimeUnit = (unit: string) =>
  Option.exists(scaleOf(unit), ({ dimension }) => dimension === "time");

export const convertedAmount = (
  amount: number,
  from: string,
  to: string
): Option.Option<number> => {
  if (unitKeyOf(from) === unitKeyOf(to)) {
    return Option.some(amount);
  }
  const fromScale = scaleOf(from);
  const toScale = scaleOf(to);
  if (
    Option.isNone(fromScale) ||
    Option.isNone(toScale) ||
    fromScale.value.dimension !== toScale.value.dimension
  ) {
    return Option.none();
  }
  return Option.some((amount * fromScale.value.toBase) / toScale.value.toBase);
};

export const canConvert = (from: string, to: string) =>
  Option.isSome(convertedAmount(1, from, to));

const shownDecimals = 100;

export const roundedAmount = (amount: number) =>
  Math.round(amount * shownDecimals) / shownDecimals;
