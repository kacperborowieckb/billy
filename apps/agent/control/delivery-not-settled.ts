import { Data, Duration } from "effect";

export class DeliveryNotSettled extends Data.TaggedError("DeliveryNotSettled")<{
  readonly messageId: number;
  readonly waited: Duration.Input;
}> {
  override get message() {
    return `The Turn of the message ${this.messageId} did not settle within ${Duration.toMillis(this.waited) / 1000} seconds.`;
  }
}
