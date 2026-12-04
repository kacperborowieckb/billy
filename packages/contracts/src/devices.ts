import { Schema } from "effect";

import { DeviceIdSchema } from "./pairing.ts";

export const devicesPath = "/app/devices";

export const revokeDevicePath = "/app/devices/revoke";

export const yourDevicesPagePath = "/app/your-devices";

export const DeviceSummarySchema = Schema.Struct({
  deviceId: DeviceIdSchema,
  deviceName: Schema.String,
  pairedAt: Schema.String,
  thisDevice: Schema.Boolean,
});

export type DeviceSummary = typeof DeviceSummarySchema.Type;

export const DeviceListSchema = Schema.Struct({
  devices: Schema.Array(DeviceSummarySchema),
});

export type DeviceList = typeof DeviceListSchema.Type;

export const RevokeDeviceRequestSchema = Schema.Struct({
  deviceId: DeviceIdSchema,
});

export type RevokeDeviceRequest = typeof RevokeDeviceRequestSchema.Type;

export const RevokedDeviceSchema = Schema.Struct({
  revoked: DeviceIdSchema,
});

export type RevokedDevice = typeof RevokedDeviceSchema.Type;

export const deviceRefusals = [
  "invalid_request",
  "no_such_device",
  "too_many_attempts",
] as const;

export const DeviceRefusalSchema = Schema.Struct({
  refusal: Schema.Literals(deviceRefusals),
});

export type DeviceRefusal = typeof DeviceRefusalSchema.Type;

export const RevokeDeviceAnswerSchema = Schema.Union([
  RevokedDeviceSchema,
  DeviceRefusalSchema,
]);

export type RevokeDeviceAnswer = typeof RevokeDeviceAnswerSchema.Type;

export const DeviceListAnswerSchema = Schema.Union([
  DeviceListSchema,
  DeviceRefusalSchema,
]);

export type DeviceListAnswer = typeof DeviceListAnswerSchema.Type;
