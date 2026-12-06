import type { ServerFrame } from "@repo/contracts/device-socket";
import type {
  PinnedMetricView,
  ProgressFrame,
  RoutineProgress,
} from "@repo/contracts/routine-progress";
import { Effect } from "effect";

import type { DeviceSocket } from "./device-socket-client.ts";

const isProgress = (frame: ServerFrame): frame is ProgressFrame =>
  frame._tag === "Progress";

const metricLines = ({ name, unit, windows }: PinnedMetricView) =>
  windows.map(
    ({ label, values, delta }) =>
      `    ${name} (${unit}), ${label}: ${values.join(", ")}; ${delta}`
  );

const routineLines = ({ name, state, heldUntil, metrics }: RoutineProgress) => [
  `  ${name} (${heldUntil === undefined ? state : `${state} until ${heldUntil}`})`,
  ...metrics.flatMap(metricLines),
];

export const progressLines = Effect.fnUntraced(function* progressLines(
  socket: DeviceSocket,
  moment: string
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadProgress" });
  const { routines } = yield* socket.frameAfter(after, "Progress", isProgress);
  return [
    `App ReadProgress ${moment} -> Progress with ${routines.length} Routines`,
    ...routines.flatMap(routineLines),
  ];
});
