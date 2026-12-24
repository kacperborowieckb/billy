import {
  nameOfPart,
  pathOfPart,
  readData,
  reportPart,
} from "../drawing-context.ts";
import { element } from "../element.ts";
import type { DrawPart } from "./draw-part.ts";

const isPictureData = (data: unknown): data is string =>
  typeof data === "string" && data.startsWith("data:image/");

export const drawPicture: DrawPart = (context, part) => {
  const alt = nameOfPart(context, part, "alt");
  const picture = readData(context, pathOfPart(part));
  const caption = part.getAttribute("caption");
  if (!isPictureData(picture)) {
    if (picture !== null) {
      reportPart(context, part, "wrong_type");
    }
    part.replaceChildren(
      element("p", { class: "no-picture" }, [`No picture: ${alt}`])
    );
    return;
  }
  part.replaceChildren(
    element("figure", {}, [
      element("img", { alt, src: picture }),
      ...(caption === null ? [] : [element("figcaption", {}, [caption])]),
    ])
  );
};
