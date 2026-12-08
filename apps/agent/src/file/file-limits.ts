export const maxTakenFileBytes = 20 * 1024 * 1024;

export const maxVoiceSeconds = 10 * 60;

export const isTooLargeToTake = (byteSize: number) =>
  byteSize > maxTakenFileBytes;

export const isTooLongToRead = (durationSeconds: number | null) =>
  durationSeconds !== null && durationSeconds > maxVoiceSeconds;
