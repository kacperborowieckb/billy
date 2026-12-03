import { Button, Host, Image, Menu } from "@expo/ui/swift-ui";
import { buttonStyle, frame, glassEffect } from "@expo/ui/swift-ui/modifiers";
import * as DocumentPicker from "expo-document-picker";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";

import { tokens, useColors } from "../theme/theme";
import { GlassSurface } from "./glass-surface";
import type { Attachment } from "./messages";

const touch = tokens.size["size-touch"];

const photoFrom = (asset: ImagePicker.ImagePickerAsset): Attachment => ({
  kind: "photo",
  uri: asset.uri,
  width: asset.width,
  height: asset.height,
});

export const AttachMenu = ({
  onAttach,
}: {
  onAttach: (attachment: Attachment) => void;
}) => {
  const colors = useColors();

  const chooseFromLibrary = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      onAttach(photoFrom(result.assets[0]));
    }
  };

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    if (!result.canceled && result.assets[0]) {
      onAttach(photoFrom(result.assets[0]));
    }
  };

  const chooseFile = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets[0]) {
      const [asset] = result.assets;
      onAttach({ kind: "file", name: asset.name, sizeBytes: asset.size });
    }
  };

  const hasNativeGlass = isLiquidGlassAvailable();
  const trigger = (
    <Image
      systemName="paperclip"
      size={22}
      color={colors.ink}
      modifiers={[
        frame({ width: touch, height: touch }),
        ...(hasNativeGlass
          ? [
              glassEffect({
                glass: { variant: "regular", interactive: true },
                shape: "circle",
              }),
            ]
          : []),
      ]}
    />
  );
  const menu = (
    <Host
      ignoreSafeArea="all"
      alignment="center"
      style={{ width: touch, height: touch }}
    >
      <Menu label={trigger} modifiers={[buttonStyle("plain")]}>
        <Button
          label="Photo Library"
          systemImage="photo.on.rectangle"
          onPress={() => {
            Haptics.selectionAsync();
            chooseFromLibrary();
          }}
        />
        <Button
          label="Take Photo"
          systemImage="camera"
          onPress={() => {
            Haptics.selectionAsync();
            takePhoto();
          }}
        />
        <Button
          label="Choose File"
          systemImage="doc"
          onPress={() => {
            Haptics.selectionAsync();
            chooseFile();
          }}
        />
      </Menu>
    </Host>
  );
  if (hasNativeGlass) {
    return menu;
  }
  return (
    <GlassSurface
      style={{ width: touch, height: touch, borderRadius: touch / 2 }}
    >
      {menu}
    </GlassSurface>
  );
};
