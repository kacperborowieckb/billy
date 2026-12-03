const secondsPerMinute = 60;

export const formatDuration = (totalSeconds: number) => {
  const whole = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(whole / secondsPerMinute);
  const seconds = whole % secondsPerMinute;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};
