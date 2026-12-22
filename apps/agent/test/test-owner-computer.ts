import { OwnerComputer as LiveOwnerComputer } from "../src/browser/owner-computer.ts";
import { fakeMachineOf } from "./fake-machine.ts";

export class OwnerComputer extends LiveOwnerComputer {
  protected override readonly startTimeoutMillis = 50;

  protected override machine() {
    return fakeMachineOf(this.ctx.id.name ?? "") as unknown as Container;
  }
}
