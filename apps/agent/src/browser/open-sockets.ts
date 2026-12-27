import { Schema } from "effect";

import type { CdpConnection, CdpEvent } from "./cdp-connection.ts";

const isNewContext = Schema.is(
  Schema.Struct({
    context: Schema.Struct({
      uniqueId: Schema.String,
      auxData: Schema.optional(
        Schema.Struct({ type: Schema.optional(Schema.String) })
      ),
    }),
  })
);

const isEndedContext = Schema.is(
  Schema.Struct({ executionContextUniqueId: Schema.String })
);

const ObjectSchema = Schema.Struct({
  result: Schema.Struct({ objectId: Schema.String }),
});

const FoundSchema = Schema.Struct({
  objects: Schema.Struct({ objectId: Schema.String }),
});

const CallSchema = Schema.Struct({
  exceptionDetails: Schema.optional(Schema.Struct({ text: Schema.String })),
});

const worldOfPage = "default";

const objectGroup = "open-sockets";

export class OpenSockets {
  readonly #connection: CdpConnection;
  readonly #question = `answer-${crypto.randomUUID()}`;
  readonly #contexts = new Map<string, Set<string>>();

  constructor(connection: CdpConnection) {
    this.#connection = connection;
  }

  get scriptOfNewPart() {
    return `{
  const sockets = globalThis.WebSocket?.prototype;
  if (sockets !== undefined) {
    const { close } = sockets;
    addEventListener(${JSON.stringify(this.#question)}, ({ data }) => { data.push(sockets, close); });
  }
}`;
  }

  observe({ method, params, sessionId = "" }: CdpEvent) {
    const contexts = this.#contexts.get(sessionId);
    if (contexts === undefined) {
      return;
    }
    if (
      method === "Runtime.executionContextCreated" &&
      isNewContext(params) &&
      (params.context.auxData?.type ?? worldOfPage) === worldOfPage
    ) {
      contexts.add(params.context.uniqueId);
    }
    if (
      method === "Runtime.executionContextDestroyed" &&
      isEndedContext(params)
    ) {
      contexts.delete(params.executionContextUniqueId);
    }
    if (method === "Runtime.executionContextsCleared") {
      contexts.clear();
    }
  }

  async closeAllOf(sessionId: string) {
    const contexts = new Set<string>();
    this.#contexts.set(sessionId, contexts);
    try {
      await this.#connection.send({ method: "Runtime.enable", sessionId });
      await Promise.all(
        [...contexts].map(async (context) => {
          try {
            await this.#closeIn(sessionId, context);
          } catch (error) {
            if (contexts.has(context)) {
              throw error;
            }
          }
        })
      );
    } finally {
      this.#contexts.delete(sessionId);
      await this.#leave(sessionId);
    }
  }

  async #closeIn(sessionId: string, uniqueContextId: string) {
    const native = Schema.decodeUnknownSync(ObjectSchema)(
      await this.#connection.send({
        method: "Runtime.evaluate",
        params: {
          expression: `(() => {
  const data = [];
  dispatchEvent(Object.assign(new Event(${JSON.stringify(this.#question)}), { data }));
  const [sockets = globalThis.WebSocket?.prototype ?? {}, close = sockets.close] = data;
  return { sockets, close };
})()`,
          uniqueContextId,
          objectGroup,
        },
        sessionId,
      })
    ).result;
    const prototype = Schema.decodeUnknownSync(ObjectSchema)(
      await this.#call(sessionId, native.objectId, {
        functionDeclaration: "function () { return this.sockets; }",
      })
    ).result;
    const { objects } = Schema.decodeUnknownSync(FoundSchema)(
      await this.#connection.send({
        method: "Runtime.queryObjects",
        params: { prototypeObjectId: prototype.objectId, objectGroup },
        sessionId,
      })
    );
    const { exceptionDetails } = Schema.decodeUnknownSync(CallSchema)(
      await this.#call(sessionId, objects.objectId, {
        functionDeclaration:
          "function ({ close }) { for (const socket of this) { if (socket.readyState < 2) { close.call(socket); } } }",
        arguments: [{ objectId: native.objectId }],
      })
    );
    if (exceptionDetails !== undefined) {
      throw new Error(
        `An open socket was not closed: ${exceptionDetails.text}`
      );
    }
  }

  #call(
    sessionId: string,
    objectId: string,
    call: Readonly<Record<string, unknown>>
  ) {
    return this.#connection.send({
      method: "Runtime.callFunctionOn",
      params: { objectId, objectGroup, ...call },
      sessionId,
    });
  }

  async #leave(sessionId: string) {
    try {
      await this.#connection.send({
        method: "Runtime.releaseObjectGroup",
        params: { objectGroup },
        sessionId,
      });
      await this.#connection.send({ method: "Runtime.disable", sessionId });
    } catch (error) {
      console.warn("A part of a page ended before its sockets", error);
    }
  }
}
