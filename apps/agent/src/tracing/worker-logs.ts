import { Effect, Logger } from "effect";

export const workerLogs = Logger.layer([Logger.consoleStructured]);

export const runLogged = <A, E>(effect: Effect.Effect<A, E>) =>
  Effect.runPromise(effect.pipe(Effect.provide(workerLogs)));
