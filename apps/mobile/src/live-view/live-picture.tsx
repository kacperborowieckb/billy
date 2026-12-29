import { Image } from "expo-image";
import type { ImageLoadEventData } from "expo-image";
import { useState } from "react";
import { ScrollView } from "react-native";
import type { LayoutChangeEvent } from "react-native";

import { useColors } from "../theme/theme";
import type { PictureResult } from "./live-screen-state";

const largestPictureScale = 2.5;
const oldOpacity = 0.45;

interface Size {
  readonly width: number;
  readonly height: number;
}

const placementOf = (picture: Size, stage: Size) => {
  const fittingScale = Math.min(
    stage.width / picture.width,
    stage.height / picture.height
  );
  return {
    size: {
      width: picture.width * fittingScale,
      height: picture.height * fittingScale,
    },
    largestZoom: Math.max(1, largestPictureScale / fittingScale),
  };
};

export const LivePicture = ({
  uri,
  isOld,
  onShown,
}: {
  uri: string;
  isOld: boolean;
  onShown: (result: PictureResult) => void;
}) => {
  const colors = useColors();
  const [stage, setStage] = useState<Size>();
  const [picture, setPicture] = useState<Size>();

  const measureStage = ({ nativeEvent }: LayoutChangeEvent) => {
    const { width, height } = nativeEvent.layout;
    setStage({ width, height });
  };

  const measurePicture = ({ source }: ImageLoadEventData) => {
    const { width, height } = source;
    setPicture((known) =>
      known?.width === width && known.height === height
        ? known
        : { width, height }
    );
  };

  const placement =
    stage === undefined ? undefined : placementOf(picture ?? stage, stage);

  return (
    <ScrollView
      onLayout={measureStage}
      centerContent
      minimumZoomScale={1}
      maximumZoomScale={placement?.largestZoom ?? 1}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      style={{ flex: 1, backgroundColor: colors["surface-sunken"] }}
      contentContainerStyle={{ alignItems: "center" }}
    >
      <Image
        source={{ uri }}
        onLoad={measurePicture}
        onDisplay={() => onShown("shown")}
        onError={() => onShown("failed")}
        cachePolicy="none"
        allowDownscaling={false}
        contentFit="contain"
        accessible
        accessibilityRole="image"
        accessibilityLabel="The page that Billy has open"
        style={[placement?.size, { opacity: isOld ? oldOpacity : 1 }]}
      />
    </ScrollView>
  );
};
