import { yourDevicesPagePath } from "@repo/contracts/devices";
import { OwnerProofEdgePathSchema } from "@repo/contracts/owner-proof";

export const devicesEdgePath =
  OwnerProofEdgePathSchema.make(yourDevicesPagePath);
