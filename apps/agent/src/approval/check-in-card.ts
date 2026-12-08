const checkInMark = ":check-in:";

export const checkInToolCallIdOf = (eventId: string, scheduleId: string) =>
  `${eventId}${checkInMark}${scheduleId}`;

export const isCheckInCard = ({
  toolCallId,
}: {
  readonly toolCallId: string;
}) => toolCallId.includes(checkInMark);
