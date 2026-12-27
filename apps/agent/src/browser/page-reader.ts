import type { CdpConnection } from "./cdp-connection.ts";
import { formFramesOf } from "./form-frames.ts";
import { capturedTreeOf } from "./page-snapshot.ts";
import { readPageTree } from "./read-page-tree.ts";
import type { FormFrames } from "./read-page-tree.ts";

export class PageReader {
  readonly #connection: CdpConnection;
  readonly #sessionId: string;
  #formFrames: FormFrames = new Map();

  constructor(connection: CdpConnection, sessionId: string) {
    this.#connection = connection;
    this.#sessionId = sessionId;
  }

  async read() {
    const tree = await this.#tree();
    this.#formFrames = await formFramesOf(
      this.#connection,
      this.#sessionId,
      tree
    );
    return readPageTree(tree, this.#formFrames);
  }

  async readAgain() {
    return readPageTree(await this.#tree(), this.#formFrames);
  }

  #tree() {
    return capturedTreeOf(this.#connection, this.#sessionId);
  }
}
