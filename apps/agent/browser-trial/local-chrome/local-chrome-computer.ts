import { browserAnswerOf } from "../../src/browser/browser-session-rpc.ts";
import { OwnerComputer } from "../../src/browser/owner-computer.ts";
import type { ComputerBindings } from "../../src/browser/owner-computer.ts";
import { LocalMachine } from "./local-machine.ts";

export interface LocalChromeEnv {
  readonly LOCAL_CHROMES_URL: string;
}

export class LocalChromeComputer extends OwnerComputer {
  protected override readonly startTimeoutMillis = 20_000;

  private readonly localMachine = new LocalMachine(
    (this.env as ComputerBindings & LocalChromeEnv).LOCAL_CHROMES_URL
  );

  // oxlint-disable-next-line class-methods-use-this
  override usableChromeSnapshot() {
    return browserAnswerOf(
      () => Promise.resolve("local-chrome"),
      "engine_unavailable"
    );
  }

  protected override machine() {
    return this.localMachine as unknown as Container;
  }
}
