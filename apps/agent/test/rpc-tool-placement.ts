import { exports, WorkerEntrypoint } from "cloudflare:workers";
import type { RpcStub } from "cloudflare:workers";
import { Effect } from "effect";

import {
  remoteToolHost,
  toolHostTargetOf,
} from "../src/model-gateway/tool-host-rpc.ts";
import type {
  ToolHostRpc,
  ToolHostTarget,
} from "../src/model-gateway/tool-host-rpc.ts";
import type { ToolHost } from "../src/model-gateway/tool-host.ts";
import { fakeToolPlacement } from "./fakes.ts";

export class ToolHostRelay extends WorkerEntrypoint {
  // oxlint-disable-next-line class-methods-use-this
  relay(target: RpcStub<ToolHostTarget>) {
    return target.dup();
  }
}

type RelayedToolHost = ToolHostRpc & Disposable;

const relayedOverRpc = (target: ToolHostTarget): Promise<RelayedToolHost> => {
  const { ToolHostRelay: relay } = exports as unknown as {
    readonly ToolHostRelay: {
      readonly relay: (target: ToolHostTarget) => Promise<RelayedToolHost>;
    };
  };
  return relay.relay(target);
};

const recordingCalls = (host: ToolHost): ToolHost => ({
  ...host,
  approvalStatusOf: (call) => {
    fakeToolPlacement.rpcCalls.push(`decide ${call.toolName}`);
    return host.approvalStatusOf(call);
  },
  run: (call) => {
    fakeToolPlacement.rpcCalls.push(`run ${call.toolName}`);
    return host.run(call);
  },
});

const placedOverRpc = (host: ToolHost) =>
  toolHostTargetOf(recordingCalls(host)).pipe(
    Effect.flatMap((target) =>
      Effect.acquireRelease(
        Effect.promise(() => relayedOverRpc(target)),
        (relayed) => Effect.sync(() => relayed[Symbol.dispose]())
      )
    ),
    Effect.map(remoteToolHost)
  );

export const placedAsInTest = (host: ToolHost) =>
  fakeToolPlacement.overRpc ? placedOverRpc(host) : Effect.succeed(host);
