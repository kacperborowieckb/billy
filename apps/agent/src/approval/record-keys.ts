export const openLoopRecordKey = (noteId: string) => `open-loop:${noteId}`;

export const scheduleRecordKey = (scheduleId: string) =>
  `schedule:${scheduleId}`;

export const serviceRecordKey = (connection: string, target: string) =>
  `service:${connection}:${target}`;
