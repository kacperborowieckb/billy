import { Schema } from "effect";

import type { CdpConnection } from "./cdp-connection.ts";

export const blankPage = "about:blank";

const TargetsSchema = Schema.Struct({
  targetInfos: Schema.Array(
    Schema.Struct({ targetId: Schema.String, type: Schema.String })
  ),
});
const TargetSchema = Schema.Struct({ targetId: Schema.String });
const SessionSchema = Schema.Struct({ sessionId: Schema.String });
const FrameTreeSchema = Schema.Struct({
  frameTree: Schema.Struct({ frame: Schema.Struct({ id: Schema.String }) }),
});

const pageTargetIds = async (connection: CdpConnection) =>
  Schema.decodeUnknownSync(TargetsSchema)(
    await connection.send({ method: "Target.getTargets" })
  )
    .targetInfos.filter(({ type }) => type === "page")
    .map(({ targetId }) => targetId);

const newPageTargetId = async (connection: CdpConnection) =>
  Schema.decodeUnknownSync(TargetSchema)(
    await connection.send({
      method: "Target.createTarget",
      params: { url: blankPage },
    })
  ).targetId;

export const attachTo = async (connection: CdpConnection, targetId: string) =>
  Schema.decodeUnknownSync(SessionSchema)(
    await connection.send({
      method: "Target.attachToTarget",
      params: { targetId, flatten: true },
    })
  ).sessionId;

export const attachToPage = async (connection: CdpConnection) => {
  const [openTargetId] = await pageTargetIds(connection);
  const targetId = openTargetId ?? (await newPageTargetId(connection));
  const sessionId = await attachTo(connection, targetId);
  const { frameTree } = Schema.decodeUnknownSync(FrameTreeSchema)(
    await connection.send({ method: "Page.getFrameTree", sessionId })
  );
  return { targetId, sessionId, mainFrameId: frameTree.frame.id };
};

export const closeOtherPages = async (
  connection: CdpConnection,
  keptTargetId: string
) => {
  const targetIds = await pageTargetIds(connection);
  await Promise.all(
    targetIds
      .filter((targetId) => targetId !== keptTargetId)
      .map((targetId) =>
        connection.send({ method: "Target.closeTarget", params: { targetId } })
      )
  );
};
