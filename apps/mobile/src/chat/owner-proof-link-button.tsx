import { useState } from "react";

import { CardButton } from "./card-button";
import type { OwnerProofLink } from "./messages";

export type OpenOwnerProofLink = (link: OwnerProofLink) => Promise<void>;

export const OwnerProofLinkButton = ({
  link,
  onOpen,
}: {
  link: OwnerProofLink;
  onOpen: OpenOwnerProofLink | undefined;
}) => {
  const [isOpening, setIsOpening] = useState(false);
  const open = async () => {
    if (onOpen === undefined || isOpening) {
      return;
    }
    setIsOpening(true);
    try {
      await onOpen(link);
    } finally {
      setIsOpening(false);
    }
  };
  return (
    <CardButton
      text={link.label}
      isPrimary
      style={{ alignSelf: "flex-start" }}
      disabled={onOpen === undefined || isOpening}
      onPress={() => {
        void open();
      }}
    />
  );
};
