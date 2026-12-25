import { penBilly } from "./pen-billy";

const canvas = document.querySelector("canvas") as HTMLCanvasElement;
const billy = penBilly(canvas, { size: 96, mood: "think" });

if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
  billy.paint();
} else {
  let before = performance.now();
  const live = (now: number) => {
    billy.rig.advance((now - before) / 1000);
    before = now;
    billy.paint();
    requestAnimationFrame(live);
  };
  requestAnimationFrame(live);
}
