import Lenis from "lenis";
import { cancelFrame, frame } from "motion";

import { movingQuery, whileMatches } from "../scripts/media";

import "lenis/dist/lenis.css";

const catchUp = 0.13;
const anchorSeconds = 1.2;

export const startGlide = () => {
  whileMatches(movingQuery, () => {
    const lenis = new Lenis({
      lerp: catchUp,
      anchors: { duration: anchorSeconds },
    });
    const advance = ({ timestamp }: { timestamp: number }) =>
      lenis.raf(timestamp);
    frame.read(advance, true);
    return () => {
      cancelFrame(advance);
      lenis.destroy();
    };
  });
};
