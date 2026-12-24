import {
  formatOfPart,
  nameOfPart,
  pathOfPart,
  readData,
  showData,
} from "../drawing-context.ts";
import { element } from "../element.ts";
import type { DrawPart } from "./draw-part.ts";

export const drawNumber: DrawPart = (context, part) => {
  const label = nameOfPart(context, part);
  const path = pathOfPart(part);
  const value = showData(context, readData(context, path), {
    format: formatOfPart(context, part),
    at: path,
  });
  const unit = part.getAttribute("unit");
  part.replaceChildren(
    element("dl", {}, [
      element("dt", {}, [label]),
      element("dd", {}, [
        element("span", { class: "value" }, [value]),
        ...(unit === null ? [] : [" ", element("span", {}, [unit])]),
      ]),
    ])
  );
};
