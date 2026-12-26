import { Effect } from "effect";

const stopInOrder = () => {
  process.kill(process.pid, "SIGTERM");
};

export const cleanUpWhenTerminalCloses = Effect.sync(() => {
  process.on("SIGHUP", stopInOrder);
});
