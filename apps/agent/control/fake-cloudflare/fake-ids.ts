import { createHash } from "node:crypto";

export const fakeId = (name: string) =>
  createHash("sha256").update(name).digest("hex").slice(0, 32);

export const fakeUuid = (name: string) => {
  const id = fakeId(name);
  return [
    id.slice(0, 8),
    id.slice(8, 12),
    id.slice(12, 16),
    id.slice(16, 20),
    id.slice(20),
  ].join("-");
};
