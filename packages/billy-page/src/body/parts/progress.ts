import {
  formatOfPart,
  nameOfPart,
  pathOfPart,
  readNumber,
  showData,
} from "../drawing-context.ts";
import { element } from "../element.ts";
import type { DrawPart } from "./draw-part.ts";

const shareOf = (value: number | null, target: number | null) =>
  value === null || target === null || target <= 0
    ? 0
    : Math.min(1, Math.max(0, value / target));

export const drawProgress: DrawPart = (context, part) => {
  const label = nameOfPart(context, part);
  const valuePath = pathOfPart(part);
  const targetPath = part.getAttribute("target") ?? "";
  const value = readNumber(context, valuePath);
  const target = readNumber(context, targetPath);
  const format = formatOfPart(context, part);
  const unit = part.getAttribute("unit");
  const words = [
    showData(context, value, { format, at: valuePath }),
    "of",
    showData(context, target, { format, at: targetPath }),
    ...(unit === null ? [] : [unit]),
  ].join(" ");
  const share = shareOf(value, target);
  part.replaceChildren(
    element("div", { class: "words" }, [
      element("span", { class: "label" }, [label]),
      element("span", { class: "value" }, [words]),
    ]),
    element(
      "div",
      {
        "aria-label": label,
        "aria-valuemax": 100,
        "aria-valuemin": 0,
        "aria-valuenow": Math.round(share * 100),
        "aria-valuetext": words,
        class: "track",
        role: "progressbar",
      },
      [element("div", { class: "fill", style: `width: ${share * 100}%` })]
    )
  );
};
