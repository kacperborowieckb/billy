import type { CallClass } from "../approval/call-class.ts";
import type { ToolDefinition } from "../model-gateway/tool-definition-schema.ts";

export interface LabMapOperation {
  readonly op: string;
  readonly callClass: CallClass;
  readonly callClassDependsOnInput: boolean;
}

export interface LabMapAbsentOperation {
  readonly op: string;
  readonly reason: string;
}

export interface LabMapTool {
  readonly definition: ToolDefinition;
  readonly callClass: CallClass;
  readonly callClassDependsOnInput: boolean;
  readonly estimatedTokens: number;
  readonly operations: readonly LabMapOperation[];
  readonly absentOperations: readonly LabMapAbsentOperation[];
}

export interface LabMapCall {
  readonly name: string;
  readonly startedBy: string;
  readonly system: string;
  readonly systemTokens: number;
  readonly tools: readonly LabMapTool[];
  readonly absentTools: readonly {
    readonly name: string;
    readonly reason: string;
  }[];
}

export interface LabMapTask {
  readonly task: string;
  readonly outsideBilly: string | null;
  readonly calls: readonly LabMapCall[];
}
