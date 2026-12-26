import { restingBoxOf } from "../paper/scale";
import { Sheet } from "../paper/sheet";
import { isStill } from "../window/motion";
import { PenBilly } from "./pen-billy";

const size = 152;
const longestFrame = 0.05;

const sheet = new Sheet(document.body);
const billy = new PenBilly(sheet, "think");
const stage = document.querySelector(".stage") as HTMLElement;

const paint = () => {
  const { left, top, width, height } = restingBoxOf(stage);
  billy.paint({ x: left + width / 2, line: top + height });
};

const layOut = () => {
  sheet.fit();
  billy.fit(size);
  paint();
};

layOut();
addEventListener("resize", layOut);

if (!isStill) {
  let before = performance.now();
  const live = (now: number) => {
    billy.rig.advance(Math.min(longestFrame, (now - before) / 1000));
    before = now;
    paint();
    requestAnimationFrame(live);
  };
  requestAnimationFrame(live);
}
