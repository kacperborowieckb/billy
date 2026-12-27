import { Schema } from "effect";

import type { CdpConnection } from "./cdp-connection.ts";
import { isPainted } from "./page-node-traits.ts";
import { capturedTreeOf } from "./page-snapshot.ts";
import type { PageNode } from "./page-snapshot.ts";
import { readPageTree } from "./read-page-tree.ts";
import type { FormFrames } from "./read-page-tree.ts";

const frameAnswerMillis = 2000;
const smallestFormPixels = 100;

const FrameTargetsSchema = Schema.Struct({
  targetInfos: Schema.Array(
    Schema.Struct({
      targetId: Schema.String,
      type: Schema.String,
      url: Schema.String,
    })
  ),
});
const FrameOwnerSchema = Schema.Struct({
  node: Schema.Struct({ frameId: Schema.optional(Schema.String) }),
});
const SessionSchema = Schema.Struct({ sessionId: Schema.String });

const noFormFrames: FormFrames = new Map();

const documentName = "#document";

const showsItsDocument = ({ children }: PageNode) =>
  children.some(({ name }) => name === documentName);

const closedFramesIn = (root: PageNode | undefined): readonly PageNode[] => {
  if (root === undefined) {
    return [];
  }
  const { layout } = root;
  const isClosedFrame =
    root.name === "iframe" &&
    !showsItsDocument(root) &&
    isPainted(root) &&
    layout !== undefined &&
    layout.width >= smallestFormPixels &&
    layout.height >= smallestFormPixels;
  return isClosedFrame ? [root] : root.children.flatMap(closedFramesIn);
};

const holdsForm = async (connection: CdpConnection, targetId: string) => {
  const { sessionId } = Schema.decodeUnknownSync(SessionSchema)(
    await connection.send({
      method: "Target.attachToTarget",
      params: { targetId, flatten: true },
    })
  );
  try {
    const { found } = readPageTree(await capturedTreeOf(connection, sessionId));
    return found.some(
      ({ element: { kind } }) => kind === "field" || kind === "select"
    );
  } finally {
    await connection.send({
      method: "Target.detachFromTarget",
      params: { sessionId },
    });
  }
};

const withinFrameTime = async <Value>(
  work: Promise<Value>,
  otherwise: Value
): Promise<Value> => {
  const late = Promise.withResolvers<Value>();
  const timer = setTimeout(() => late.resolve(otherwise), frameAnswerMillis);
  try {
    return await Promise.race([work, late.promise]);
  } catch (error) {
    console.warn("A frame of a page was not read", error);
    return otherwise;
  } finally {
    clearTimeout(timer);
  }
};

export const formFramesOf = async (
  connection: CdpConnection,
  sessionId: string,
  root: PageNode | undefined
): Promise<FormFrames> => {
  const frames = closedFramesIn(root);
  if (frames.length === 0) {
    return noFormFrames;
  }
  const { targetInfos } = Schema.decodeUnknownSync(FrameTargetsSchema)(
    await connection.send({ method: "Target.getTargets" })
  );
  const addressOf = async ({ backendNodeId }: PageNode) => {
    const { node } = Schema.decodeUnknownSync(FrameOwnerSchema)(
      await connection.send({
        method: "DOM.describeNode",
        params: { backendNodeId },
        sessionId,
      })
    );
    const target = targetInfos.find(
      ({ targetId, type, url }) =>
        type === "iframe" && targetId === node.frameId && /^https?:/iu.test(url)
    );
    return target !== undefined &&
      (await holdsForm(connection, target.targetId))
      ? ([backendNodeId, target.url] as const)
      : undefined;
  };
  const found = await Promise.all(
    frames.map((frame) => withinFrameTime(addressOf(frame), undefined))
  );
  return new Map(found.filter((entry) => entry !== undefined));
};
