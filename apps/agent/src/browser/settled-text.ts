import type { ElementKind } from "./browser-look.ts";

export interface NamedControl {
  readonly kind: ElementKind;
  readonly name: string;
  readonly isChosen: boolean;
}

const kindsThatOfferAChoice: ReadonlySet<ElementKind> = new Set([
  "link",
  "button",
  "checkbox",
  "radio",
]);

export const shapeOf = (name: string) =>
  name.replaceAll(/\p{Letter}+/gu, "a").replaceAll(/\d+/gu, "0");

const holdsDigit = (name: string) => /\d/u.test(name);

export const offeredOnly = <Control extends NamedControl>(
  controls: readonly Control[]
): readonly Control[] => {
  const open = controls.filter(
    ({ kind, isChosen }) => kindsThatOfferAChoice.has(kind) && !isChosen
  );
  const counts = new Map<string, number>();
  for (const { name } of open) {
    const shape = shapeOf(name);
    counts.set(shape, (counts.get(shape) ?? 0) + 1);
  }
  return open.filter(
    ({ kind, name }) =>
      kind === "checkbox" ||
      kind === "radio" ||
      !holdsDigit(name) ||
      (counts.get(shapeOf(name)) ?? 0) > 1
  );
};
