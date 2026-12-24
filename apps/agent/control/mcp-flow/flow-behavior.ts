const outboxDelaySeconds = 5;

export const flowBehavior = {
  burstQuietMillis: 0,
  outboxDelayMillis: outboxDelaySeconds * 1000,
  quietHours: { start: "00:00", end: "00:00" },
};

export const flowOutboxLine = `Adds in ${outboxDelaySeconds} s: `;
