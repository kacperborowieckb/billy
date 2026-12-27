import { Schema } from "effect";

import { browserFailedOf } from "./browser-failed.ts";
import type { CdpConnection } from "./cdp-connection.ts";
import type { PageActivity } from "./page-activity.ts";
import type { PageInput, Point } from "./page-input.ts";
import type { RequestGuard } from "./request-guard.ts";
import type { SendClick, SendReport, ValueHold } from "./send-click.ts";
import { SocketPools } from "./socket-pools.ts";

interface ReadyToSend {
  readonly _tag: "Ready";
  readonly pools: SocketPools;
  readonly point: Point;
}

type NotClicked = Extract<SendReport, { readonly _tag: "NotClicked" }>;

interface QuestionsOfSend {
  readonly accepts: string | undefined;
  refused: string | undefined;
}

const isQuestion = Schema.is(
  Schema.Struct({
    type: Schema.Literals(["confirm", "prompt"]),
    message: Schema.String,
  })
);

export interface FormSenderParts {
  readonly connection: CdpConnection;
  readonly guard: RequestGuard;
  readonly activity: PageActivity;
  readonly input: PageInput;
  readonly placeOf: (element: number) => Promise<{ readonly point: Point }>;
}

export class FormSender {
  readonly #parts: FormSenderParts;
  #hold: ValueHold | undefined;
  #questions: QuestionsOfSend | undefined;

  constructor(parts: FormSenderParts) {
    this.#parts = parts;
  }

  holdValues(hold: ValueHold) {
    this.#parts.guard.holdValues(hold);
    this.#hold = hold;
  }

  acceptsQuestion(params: unknown) {
    if (this.#questions === undefined || !isQuestion(params)) {
      return false;
    }
    if (
      params.type === "confirm" &&
      params.message === this.#questions.accepts
    ) {
      return true;
    }
    this.#questions.refused ??= params.message;
    return false;
  }

  async sendOnce(click: SendClick): Promise<SendReport> {
    const hold = this.#hold;
    this.#hold = undefined;
    if (hold === undefined) {
      return { _tag: "NotClicked", detail: "nothing is ready to send" };
    }
    const ready = await this.#readyToSend(click.element);
    if (ready._tag === "NotClicked") {
      return ready;
    }
    try {
      return await this.#pressOnce(ready, click, hold);
    } finally {
      await ready.pools.leave();
    }
  }

  async #readyToSend(element: number): Promise<ReadyToSend | NotClicked> {
    let pools: SocketPools | undefined;
    try {
      pools = await SocketPools.open(this.#parts.connection);
      const { point } = await this.#parts.placeOf(element);
      return { _tag: "Ready", pools, point };
    } catch (error) {
      await pools?.leave();
      return {
        _tag: "NotClicked",
        detail: browserFailedOf(error, "command_refused").message,
      };
    }
  }

  async #pressOnce(
    { point, pools }: ReadyToSend,
    { accepts }: SendClick,
    hold: ValueHold
  ): Promise<SendReport> {
    const { guard, input, activity } = this.#parts;
    const gate = guard.openGate(hold, () => pools.closeAll());
    const questions: QuestionsOfSend = { accepts, refused: undefined };
    this.#questions = questions;
    await input.press(point);
    await activity.settled();
    const mayHaveSent = gate.hasSent;
    if (!mayHaveSent) {
      guard.closeGate();
    }
    return {
      _tag: "Clicked",
      mayHaveSent,
      ...(questions.refused === undefined
        ? {}
        : { question: questions.refused }),
    };
  }
}
