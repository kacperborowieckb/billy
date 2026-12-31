const minuteOf = (sentAt: string) => sentAt.slice(0, 16).replace("T", " ");

export const fileNameOf = (label: string, sentAt: string) =>
  `${label} ${minuteOf(sentAt)} UTC`;

export const charactersThatNoFilenameHolds = /[\\/:*?"<>|\p{C}]+/gu;

const extensionsOfMediaTypes: ReadonlyMap<string, string> = new Map([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
  ["audio/ogg", "ogg"],
  ["audio/mpeg", "mp3"],
  ["audio/mp3", "mp3"],
  ["audio/mp4", "m4a"],
  ["audio/m4a", "m4a"],
  ["audio/x-m4a", "m4a"],
  ["audio/aac", "aac"],
  ["audio/wav", "wav"],
  ["audio/x-wav", "wav"],
  ["audio/webm", "webm"],
  ["audio/flac", "flac"],
  ["text/csv", "csv"],
]);

const extensionOf = (mediaType: string) =>
  extensionsOfMediaTypes.get(
    mediaType.replace(/;.*$/su, "").trim().toLowerCase()
  );

export const originalFilenameOf = ({
  name,
  mediaType,
}: {
  readonly name: string;
  readonly mediaType: string;
}) => {
  const filename = name.replaceAll(charactersThatNoFilenameHolds, "-").trim();
  const extension = extensionOf(mediaType);
  return extension === undefined ||
    filename.toLowerCase().endsWith(`.${extension}`)
    ? filename
    : `${filename}.${extension}`;
};
