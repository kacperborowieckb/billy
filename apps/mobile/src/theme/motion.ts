import { Easing, cubicBezier } from "react-native-reanimated";

import { tokens } from "./theme";

const { motion } = tokens;

export const quickMilliseconds = motion["duration-quick"].milliseconds;
export const standardMilliseconds = motion["duration-standard"].milliseconds;

const [x1, y1, x2, y2] = motion["easing-standard"].cubicBezier;

export const standardEasing = Easing.bezier(x1, y1, x2, y2);

export const standardTimingFunction = cubicBezier(x1, y1, x2, y2);

export const settleSpring = { duration: 400, dampingRatio: 1 } as const;
