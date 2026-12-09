import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Alert } from "react-native";

import { byteSizeOf } from "./attachment-store";
import { audioDurationSecondsOf } from "./audio-duration";
import { GlassMenu } from "./glass-menu";
import type { PickedAttachment } from "./pending-file";

type Attach = (attachment: PickedAttachment) => void;

const unknownMediaType = "application/octet-stream";

const photoFrom = (asset: ImagePicker.ImagePickerAsset): PickedAttachment => ({
  uri: asset.uri,
  name: asset.fileName ?? "Photo",
  mediaType: asset.mimeType ?? "image/jpeg",
  byteSize: byteSizeOf(asset.uri),
  recordedByOwner: false,
  width: asset.width,
  height: asset.height,
});

const chooseFromLibrary = async (onAttach: Attach) => {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.8,
  });
  if (!result.canceled && result.assets[0]) {
    onAttach(photoFrom(result.assets[0]));
  }
};

const takePhoto = async (onAttach: Attach) => {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    return;
  }
  const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
  if (!result.canceled && result.assets[0]) {
    onAttach(photoFrom(result.assets[0]));
  }
};

const documentFrom = async (
  asset: DocumentPicker.DocumentPickerAsset
): Promise<PickedAttachment> => {
  const mediaType = asset.mimeType ?? unknownMediaType;
  const durationSeconds = mediaType.startsWith("audio/")
    ? await audioDurationSecondsOf(asset.uri)
    : undefined;
  return {
    uri: asset.uri,
    name: asset.name,
    mediaType,
    byteSize: asset.size ?? byteSizeOf(asset.uri),
    recordedByOwner: false,
    ...(durationSeconds === undefined ? {} : { durationSeconds }),
  };
};

const chooseFile = async (onAttach: Attach) => {
  const result = await DocumentPicker.getDocumentAsync({
    copyToCacheDirectory: true,
  });
  if (!result.canceled && result.assets[0]) {
    onAttach(await documentFrom(result.assets[0]));
  }
};

const reportingFailure = (pick: () => Promise<void>) => async () => {
  try {
    await pick();
  } catch (error) {
    console.warn("The file was not picked", error);
    Alert.alert("The file could not be attached.");
  }
};

export const AttachMenu = ({ onAttach }: { onAttach: Attach }) => (
  <GlassMenu
    symbol="paperclip"
    items={[
      {
        label: "Photo Library",
        systemImage: "photo.on.rectangle",
        onPress: reportingFailure(() => chooseFromLibrary(onAttach)),
      },
      {
        label: "Take Photo",
        systemImage: "camera",
        onPress: reportingFailure(() => takePhoto(onAttach)),
      },
      {
        label: "Choose File",
        systemImage: "doc",
        onPress: reportingFailure(() => chooseFile(onAttach)),
      },
    ]}
  />
);
