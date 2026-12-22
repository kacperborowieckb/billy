import { base64UrlOf } from "../src/base64-url.ts";

export const fakeOAuthAccountName = "Pat Reader";

export const fakeIdTokenOf = (claims: Readonly<Record<string, unknown>>) =>
  [{ alg: "none" }, claims, {}]
    .map((part) => base64UrlOf(new TextEncoder().encode(JSON.stringify(part))))
    .join(".");

export const identityFieldsOf = ({
  withAccountName,
  workspaceName,
  idTokenEmail,
}: {
  readonly withAccountName: boolean;
  readonly workspaceName: string | undefined;
  readonly idTokenEmail: string | undefined;
}) => ({
  ...(withAccountName ? { account_name: fakeOAuthAccountName } : {}),
  ...(workspaceName === undefined ? {} : { workspace_name: workspaceName }),
  ...(idTokenEmail === undefined
    ? {}
    : { id_token: fakeIdTokenOf({ email: idTokenEmail }) }),
});
