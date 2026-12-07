export const sampleMessageId = 7;

export interface NumberedMessage {
  readonly text: string;
  readonly updateId: number;
  readonly messageId: number;
  readonly forwardedFrom?: string;
  readonly repliesToMessageId?: number | undefined;
}

interface SentTexts {
  readonly messages: readonly string[];
  readonly burst: boolean;
  readonly forward: string | undefined;
  readonly forwardFirst?: boolean | undefined;
}

const forwardSender = "Ana";

const forwardIndexOf = ({ messages, forward, forwardFirst }: SentTexts) => {
  if (forward === undefined) {
    return;
  }
  return forwardFirst === true ? 0 : messages.length - 1;
};

export const messageGroups = (texts: SentTexts) => {
  const { messages, burst, forward, forwardFirst } = texts;
  const forwardIndex = forwardIndexOf(texts);
  const sent = messages.flatMap((text, index) => [
    ...(index === forwardIndex && forward !== undefined
      ? [{ text: forward, forwardedFrom: forwardSender }]
      : []),
    { text },
  ]);
  const numbered = sent.map((message, index): NumberedMessage => ({
    ...message,
    updateId: index + 1,
    messageId: sampleMessageId + index + 1,
  }));
  if (burst) {
    return [numbered];
  }
  const together = forward === undefined || forwardFirst === true ? 1 : 2;
  return [
    ...numbered.slice(0, -together).map((message) => [message]),
    numbered.slice(-together),
  ];
};
