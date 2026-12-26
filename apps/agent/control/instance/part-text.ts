const byteUnits = ["B", "KB", "MB", "GB", "TB"] as const;

const bytesPerUnit = 1024;

export const sizeText = (bytes: number) => {
  const power = Math.min(
    bytes < 1 ? 0 : Math.floor(Math.log(bytes) / Math.log(bytesPerUnit)),
    byteUnits.length - 1
  );
  return `${Math.round(bytes / bytesPerUnit ** power)} ${byteUnits[power]}`;
};

export const counted = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;
