import type { ShownPageCard } from "../display-transcript/shown-items.ts";
import type { OutgoingPageCard, OutgoingPicture } from "./channel.ts";

interface PageCardParts extends ShownPageCard {
  readonly picture: OutgoingPicture | undefined;
}

export const shownPageCardOf = ({
  conversationId,
  pageId,
  name,
  picture,
}: OutgoingPageCard): PageCardParts => ({
  pageId,
  text: name,
  picture:
    picture === undefined
      ? undefined
      : { ...picture, conversationId, name, caption: name },
});
