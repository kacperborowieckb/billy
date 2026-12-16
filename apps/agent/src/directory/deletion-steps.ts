export const deletionSteps = [
  "devices",
  "connected_services",
  "personal_agent",
  "files",
  "directory",
] as const;

export type DeletionStep = (typeof deletionSteps)[number];
