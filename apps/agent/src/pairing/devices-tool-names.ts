import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const devicesToolName = "devices";

export const deviceOps = ["connect", "show"] as const;

export type DeviceOp = (typeof deviceOps)[number];

export const devicesWith = (op: DeviceOp) => operationText(devicesToolName, op);

export const devicesOperationKey = <Op extends DeviceOp>(op: Op) =>
  operationKeyOf(devicesToolName, op);
