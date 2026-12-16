export const inviteStates = [
  "waiting",
  "joined",
  "cancelled",
  "expired",
] as const;

export type InviteState = (typeof inviteStates)[number];

export interface InviteTimes {
  readonly ownerId: string | null;
  readonly cancelledAt: string | null;
  readonly expiresAt: string;
}

export const inviteStateAt = (
  { ownerId, cancelledAt, expiresAt }: InviteTimes,
  now: string
): InviteState => {
  if (ownerId !== null) {
    return "joined";
  }
  if (cancelledAt !== null) {
    return "cancelled";
  }
  return expiresAt > now ? "waiting" : "expired";
};
