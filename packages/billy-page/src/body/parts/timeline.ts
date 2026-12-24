import {
  formatOfPart,
  nameOfPart,
  pathOfPart,
  readData,
  readList,
  showData,
  withNames,
} from "../drawing-context.ts";
import { element } from "../element.ts";
import type { DrawPart } from "./draw-part.ts";

export const drawTimeline: DrawPart = (context, part, fillNodes) => {
  const label = nameOfPart(context, part);
  const path = pathOfPart(part);
  const timeName = part.getAttribute("time") ?? "time";
  const format = formatOfPart(context, part) ?? "datetime";
  const template = [...part.childNodes];
  const moments = readList(context, path).map((item) => {
    const itemContext = withNames(context, { item });
    const timePath = `item.${timeName}`;
    const body = element(
      "div",
      { class: "moment" },
      template.map((node) => node.cloneNode(true))
    );
    fillNodes(itemContext, body);
    return element("li", {}, [
      element("span", { class: "when" }, [
        showData(itemContext, readData(itemContext, timePath), {
          format,
          at: timePath,
        }),
      ]),
      body,
    ]);
  });
  part.replaceChildren(element("ol", { "aria-label": label }, moments));
};
