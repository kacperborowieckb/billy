import type { DocumentFrame } from "@repo/contracts/transcript";
import { Directory, File, Paths } from "expo-file-system";
import { Share } from "react-native";

const openedDocuments = () => new Directory(Paths.cache, "opened-documents");

const safeFilenameOf = (filename: string) =>
  filename.replaceAll(/[/\\:]/gu, "-").trim() || "document.txt";

export const clearOpenedDocuments = () => {
  const directory = openedDocuments();
  if (directory.exists) {
    directory.delete();
  }
  return directory;
};

const freshDocumentFile = (filename: string) => {
  const directory = clearOpenedDocuments();
  directory.create({ intermediates: true });
  const file = new File(directory, safeFilenameOf(filename));
  file.create();
  return file;
};

const writtenDocument = async ({
  filename,
  text,
  base64,
}: Pick<DocumentFrame, "base64" | "filename" | "text">) => {
  const file = freshDocumentFile(filename);
  await (base64 === undefined
    ? file.write(text)
    : file.write(base64, { encoding: "base64" }));
  return file;
};

export const openDocument = async ({
  filename,
  text,
  base64,
}: DocumentFrame) => {
  const file = await writtenDocument({ filename, text, base64 });
  if (await File.canPreview(file)) {
    await File.preview(file, { title: filename });
    return;
  }
  await Share.share({ url: file.uri, title: filename });
};

export const shareCopy = async ({
  filename,
  base64,
}: Required<Pick<DocumentFrame, "base64" | "filename">>) => {
  const file = await writtenDocument({ filename, text: "", base64 });
  await Share.share({ url: file.uri, title: filename });
};
