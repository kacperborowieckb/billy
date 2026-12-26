import { OwnerComputer } from "../../src/browser/owner-computer.ts";
import { LocalMachine } from "./local-machine.ts";

export interface LocalChromeEnv {
  readonly LOCAL_CHROMES_URL: string;
}

export class LocalChromeComputer extends OwnerComputer {
  protected override readonly startTimeoutMillis = 20_000;

  private readonly localMachine = new LocalMachine(
    (this.env as LocalChromeEnv).LOCAL_CHROMES_URL
  );

  protected override machine() {
    return this.localMachine as unknown as Container;
  }
}
