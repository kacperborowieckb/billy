import { Effect } from "effect";

import type { DeviceTarget } from "../device-chat.ts";
import type { readFlowObservation } from "./flow-observation.ts";
import type { FlowOwner, LocalFakes } from "./flow-owner.ts";
import type { changeFlowTool } from "./flow-tool-change.ts";

export interface FlowRun {
  readonly owner: FlowOwner;
  readonly workerUrl: URL;
  readonly botToken: string;
  readonly telegramUserId: number;
  readonly device: DeviceTarget;
  readonly observe: ReturnType<typeof readFlowObservation>;
  readonly reviews: LocalFakes["reviews"];
  readonly modelCallCount: () => number;
  readonly changeTool: (tool: string) => ReturnType<typeof changeFlowTool>;
}

export const callsOf = ({ observe }: FlowRun, name: string) =>
  observe.pipe(
    Effect.map(({ serverCalls }) =>
      serverCalls.filter(({ tool }) => tool === name)
    )
  );
