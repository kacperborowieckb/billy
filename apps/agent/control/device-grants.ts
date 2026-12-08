import type { ServerFrame } from "@repo/contracts/device-socket";
import type { GrantsFrame, GrantView } from "@repo/contracts/grants";
import { Effect } from "effect";

import type { DeviceSocket } from "./device-socket-client.ts";

const isGrants = (frame: ServerFrame): frame is GrantsFrame =>
  frame._tag === "Grants";

const grantLine = ({ target, service, tool, uses, lastUsedAt }: GrantView) =>
  `  ${target} (${service}: ${tool}), uses ${uses}, last used ${lastUsedAt ?? "never"}`;

const listLines = (heading: string, grants: readonly GrantView[]) => [
  `${heading} -> Grants with ${grants.length} live Grants`,
  ...grants.map(grantLine),
];

const readGrants = Effect.fnUntraced(function* readGrants(
  socket: DeviceSocket
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadGrants" });
  const { grants } = yield* socket.frameAfter(after, "Grants", isGrants);
  return grants;
});

export const grantLines = Effect.fnUntraced(function* grantLines(
  socket: DeviceSocket,
  moment: string
) {
  return listLines(`App ReadGrants ${moment}`, yield* readGrants(socket));
});

export const revokeGrantLines = Effect.fnUntraced(function* revokeGrantLines(
  socket: DeviceSocket
) {
  const lines: string[] = [];
  for (const { grantId, target } of yield* readGrants(socket)) {
    const after = socket.frames.length;
    socket.send({ _tag: "RevokeGrant", grantId });
    const { grants } = yield* socket.frameAfter(after, "Grants", isGrants);
    lines.push(...listLines(`App RevokeGrant of ${target}`, grants));
  }
  return lines;
});
