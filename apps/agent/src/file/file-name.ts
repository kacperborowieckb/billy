const minuteOf = (sentAt: string) => sentAt.slice(0, 16).replace("T", " ");

export const fileNameOf = (label: string, sentAt: string) =>
  `${label} ${minuteOf(sentAt)} UTC`;
