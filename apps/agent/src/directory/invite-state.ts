export const inviteStates = [
  "waiting",
  "joined",
  "removed",
  "cancelled",
  "expired",
] as const;

export type InviteState = (typeof inviteStates)[number];

export interface InviteTimes {
  readonly ownerId: string | null;
  readonly cancelledAt: string | null;
  readonly expiresAt: string;
  readonly removedAt: string | null;
}

export const inviteStateAt = (
  { ownerId, cancelledAt, expiresAt, removedAt }: InviteTimes,
  now: string
): InviteState => {
  if (ownerId !== null) {
    return removedAt === null ? "joined" : "removed";
  }
  if (cancelledAt !== null) {
    return "cancelled";
  }
  return expiresAt > now ? "waiting" : "expired";
};
