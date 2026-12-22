import { Schema } from "effect";

import { BrowserFailed } from "./browser-failed.ts";

const commandTimeoutMillis = 45_000;

const CdpMessageSchema = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.optional(Schema.Number),
    method: Schema.optional(Schema.String),
    sessionId: Schema.optional(Schema.String),
    params: Schema.optional(Schema.Unknown),
    result: Schema.optional(Schema.Unknown),
    error: Schema.optional(Schema.Struct({ message: Schema.String })),
  })
);

export interface CdpEvent {
  readonly method: string;
  readonly sessionId: string | undefined;
  readonly params: unknown;
}

export interface CdpCommand {
  readonly method: string;
  readonly params?: Record<string, unknown>;
  readonly sessionId?: string;
}

const connectionDropped = (detail: string) =>
  new BrowserFailed({ reason: "connection_dropped", detail });

export class CdpConnection {
  readonly #socket: WebSocket;
  readonly #pending = new Map<number, PromiseWithResolvers<unknown>>();
  readonly #listeners = new Set<(event: CdpEvent) => void>();
  #lastId = 0;
  #dropDetail: string | undefined;

  constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.accept();
    socket.addEventListener("message", ({ data }) => this.#receive(data));
    socket.addEventListener("close", ({ code, reason }) =>
      this.#drop(`close ${code} ${reason}`.trim())
    );
    socket.addEventListener("error", ({ message }) =>
      this.#drop(`error ${message}`)
    );
  }

  listen(listener: (event: CdpEvent) => void) {
    this.#listeners.add(listener);
  }

  async send({ method, params = {}, sessionId }: CdpCommand) {
    if (this.#dropDetail !== undefined) {
      throw connectionDropped(this.#dropDetail);
    }
    this.#lastId += 1;
    const id = this.#lastId;
    const answer = Promise.withResolvers<unknown>();
    this.#pending.set(id, answer);
    const timer = setTimeout(
      () =>
        answer.reject(
          new BrowserFailed({
            reason: "timed_out",
            detail: `${method} gave no answer in time`,
          })
        ),
      commandTimeoutMillis
    );
    this.#socket.send(JSON.stringify({ id, method, params, sessionId }));
    try {
      return await answer.promise;
    } finally {
      clearTimeout(timer);
      this.#pending.delete(id);
    }
  }

  close() {
    this.#drop("closed by Billy");
    this.#socket.close(1000);
  }

  #receive(data: unknown) {
    const text =
      typeof data === "string"
        ? data
        : new TextDecoder().decode(data as ArrayBuffer);
    const message = Schema.decodeUnknownSync(CdpMessageSchema)(text);
    if (message.id !== undefined) {
      const answer = this.#pending.get(message.id);
      if (message.error === undefined) {
        answer?.resolve(message.result);
      } else {
        answer?.reject(
          new BrowserFailed({
            reason: "command_refused",
            detail: message.error.message,
          })
        );
      }
      return;
    }
    const { method, sessionId, params } = message;
    if (method !== undefined) {
      for (const listener of this.#listeners) {
        listener({ method, sessionId, params });
      }
    }
  }

  #drop(detail: string) {
    if (this.#dropDetail !== undefined) {
      return;
    }
    this.#dropDetail = detail;
    for (const answer of this.#pending.values()) {
      answer.reject(connectionDropped(detail));
    }
  }
}
