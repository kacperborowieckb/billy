import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";

import { GlassMenu } from "./glass-menu";
import type { Attachment } from "./messages";

const photoFrom = (asset: ImagePicker.ImagePickerAsset): Attachment => ({
  kind: "photo",
  uri: asset.uri,
  width: asset.width,
  height: asset.height,
});

const chooseFromLibrary = async (
  onAttach: (attachment: Attachment) => void
) => {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.8,
  });
  if (!result.canceled && result.assets[0]) {
    onAttach(photoFrom(result.assets[0]));
  }
};

const takePhoto = async (onAttach: (attachment: Attachment) => void) => {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    return;
  }
  const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
  if (!result.canceled && result.assets[0]) {
    onAttach(photoFrom(result.assets[0]));
  }
};

const chooseFile = async (onAttach: (attachment: Attachment) => void) => {
  const result = await DocumentPicker.getDocumentAsync({
    copyToCacheDirectory: true,
  });
  if (!result.canceled && result.assets[0]) {
    const [asset] = result.assets;
    onAttach({ kind: "file", name: asset.name, sizeBytes: asset.size });
  }
};

export const AttachMenu = ({
  onAttach,
}: {
  onAttach: (attachment: Attachment) => void;
}) => (
  <GlassMenu
    symbol="paperclip"
    items={[
      {
        label: "Photo Library",
        systemImage: "photo.on.rectangle",
        onPress: () => chooseFromLibrary(onAttach),
      },
      {
        label: "Take Photo",
        systemImage: "camera",
        onPress: () => takePhoto(onAttach),
      },
      {
        label: "Choose File",
        systemImage: "doc",
        onPress: () => chooseFile(onAttach),
      },
    ]}
  />
);
