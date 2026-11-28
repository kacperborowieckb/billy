export const secretMethodNames = [
  "client_secret_basic",
  "client_secret_post",
] as const;

export type SecretMethodName = (typeof secretMethodNames)[number];

export const secretMethodOfName = (name: SecretMethodName) =>
  name === "client_secret_basic" ? "basic" : "post";
