import type { DocumentFrame } from "@repo/contracts/transcript";
import { Image } from "expo-image";
import { useEffect, useEffectEvent, useState } from "react";
import { View } from "react-native";

import { tokens, useColors } from "../theme/theme";
import { CardButton } from "./card-button";
import type { PageCard } from "./messages";

const pictureWidth = 220;
const pictureHeight = 260;

export interface PageCardHandlers {
  readonly onOpen: (pageId: string) => void;
  readonly isConnected: boolean;
  readonly readPicture: (
    itemId: string,
    onAnswer: (document: DocumentFrame | undefined) => void
  ) => void;
}

const usePagePicture = (
  itemId: string,
  { isConnected, readPicture }: PageCardHandlers
) => {
  const [base64, setBase64] = useState<string | undefined>(undefined);
  const isMissing = base64 === undefined;
  const read = useEffectEvent(() =>
    readPicture(itemId, (document) => setBase64(document?.base64))
  );
  useEffect(() => {
    if (isConnected && isMissing) {
      read();
    }
  }, [isConnected, isMissing]);
  return base64;
};

const ReadPicture = ({
  itemId,
  handlers,
}: {
  itemId: string;
  handlers: PageCardHandlers;
}) => {
  const colors = useColors();
  const base64 = usePagePicture(itemId, handlers);
  return (
    <View
      style={{
        width: pictureWidth,
        height: pictureHeight,
        overflow: "hidden",
        borderRadius: tokens.radius["radius-md"],
        backgroundColor: colors.surface,
        marginBottom: tokens.space["space-2"],
      }}
    >
      {base64 === undefined ? null : (
        <Image
          source={{ uri: `data:image/jpeg;base64,${base64}` }}
          cachePolicy="none"
          contentFit="cover"
          contentPosition="top"
          accessible={false}
          style={{ flex: 1 }}
        />
      )}
    </View>
  );
};

interface PageCardProps {
  card: PageCard | undefined;
  handlers: PageCardHandlers | undefined;
}

export const PagePicture = ({ card, handlers }: PageCardProps) =>
  card?.pictureItemId === undefined || handlers === undefined ? null : (
    <ReadPicture itemId={card.pictureItemId} handlers={handlers} />
  );

export const OpenPageButton = ({ card, handlers }: PageCardProps) =>
  card === undefined || handlers === undefined ? null : (
    <CardButton
      text="Open"
      onPress={() => handlers.onOpen(card.pageId)}
      style={{ marginTop: tokens.space["space-1"] }}
    />
  );
