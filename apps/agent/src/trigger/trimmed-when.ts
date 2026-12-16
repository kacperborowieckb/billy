export const trimmedWhen = (when: string) =>
  when.trim().replace(/[.?!]+$/u, "");
