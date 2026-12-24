import type { OutgoingPageCard, OutgoingPicture } from "./channel.ts";

interface ShownPageCard {
  readonly text: string;
  readonly picture: OutgoingPicture | undefined;
}

export const shownPageCardOf = ({
  conversationId,
  name,
  picture,
}: OutgoingPageCard): ShownPageCard => ({
  text: name,
  picture:
    picture === undefined
      ? undefined
      : { ...picture, conversationId, name, caption: name },
});
