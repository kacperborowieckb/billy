import { Effect } from "effect";

const stopLikeCtrlC = () => {
  process.kill(process.pid, "SIGTERM");
};

export const cleanUpWhenTerminalCloses = Effect.sync(() => {
  process.on("SIGHUP", stopLikeCtrlC);
});
