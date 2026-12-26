import { Data, Effect } from "effect";
import { Prompt } from "effect/cli";

import { accountApiOf, listAccounts } from "./cloudflare-api.ts";
import type { CloudflareAccount, LoginToken } from "./cloudflare-api.ts";

export class NoCloudflareAccount extends Data.TaggedError(
  "NoCloudflareAccount"
)<{ readonly message: string }> {}

const withIdWhenNamesRepeat = (
  { id, name }: CloudflareAccount,
  accounts: readonly CloudflareAccount[]
) =>
  accounts.filter((account) => account.name === name).length > 1
    ? `${name} (${id})`
    : name;

export const askForAccount = (accounts: readonly CloudflareAccount[]) =>
  Prompt.run(
    Prompt.Select({
      message: "Which Cloudflare account?",
      choices: accounts.map((account) => ({
        title: withIdWhenNamesRepeat(account, accounts),
        value: account,
      })),
    })
  );

export const openAccount = Effect.fnUntraced(function* openAccount<E, R>(
  token: LoginToken,
  chooseAccount: (
    accounts: readonly CloudflareAccount[]
  ) => Effect.Effect<CloudflareAccount, E, R>
) {
  const accounts = yield* listAccounts(token);
  const [onlyAccount] = accounts;
  if (onlyAccount === undefined) {
    return yield* new NoCloudflareAccount({
      message:
        "This Cloudflare login has no account. Run pnpm exec wrangler login in the folder apps/agent, log in as the person who has the account, and then run the command again.",
    });
  }
  const account =
    accounts.length === 1 ? onlyAccount : yield* chooseAccount(accounts);
  return accountApiOf(token, account);
});
