import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import {
  changedTelegramLogin,
  loginOfAnotherAccount,
  oldTelegramLogin,
  signTelegramFields,
  validTelegramLogin,
} from "../bench/telegram-login.ts";

const login = {
  telegramUserId: 1001,
  botToken: "123456:test-token",
  signedAt: new Date("2026-12-24T09:00:00Z"),
};

const checkAsTelegramDocs = (loginData: string, botToken: string) => {
  const fields = new URLSearchParams(loginData);
  const hash = fields.get("hash");
  fields.delete("hash");
  fields.sort();
  const checkedText = [...fields]
    .map(([name, value]) => `${name}=${value}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  return {
    isSigned:
      createHmac("sha256", secret).update(checkedText).digest("hex") === hash,
    signedAt: Number(fields.get("auth_date")) * 1000,
    telegramUserId: JSON.parse(fields.get("user") ?? "{}").id,
  };
};

describe("the maker of signed Telegram login data", () => {
  it("gives the hash of a published example", async () => {
    const signed = await signTelegramFields(
      {
        auth_date: "1662771648",
        query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
        user: '{"id":279058397,"first_name":"Vladislav","last_name":"Kibenko","username":"vdkfrost","language_code":"ru","is_premium":true}',
      },
      "5768337691:AAH5YkoiEuPk8-FZa32hStHTqXiLPtAEhx8"
    );
    assert.equal(
      new URLSearchParams(signed).get("hash"),
      "c501b71e775f74ce10e377dea85a7ea24ecd640b223ea86dfe453e0eaed2e2b2"
    );
  });

  it("makes a valid login that only its own bot token confirms", async () => {
    const valid = await validTelegramLogin(login);
    assert.deepEqual(checkAsTelegramDocs(valid, login.botToken), {
      isSigned: true,
      signedAt: login.signedAt.getTime(),
      telegramUserId: 1001,
    });
    assert.equal(checkAsTelegramDocs(valid, "654321:other").isSigned, false);
  });

  it("makes an old login with a good signature", async () => {
    const old = checkAsTelegramDocs(
      await oldTelegramLogin(login),
      login.botToken
    );
    assert.equal(old.isSigned, true);
    assert.equal(login.signedAt.getTime() - old.signedAt, 48 * 60 * 60 * 1000);
  });

  it("makes a changed login with a bad signature", async () => {
    const changed = checkAsTelegramDocs(
      await changedTelegramLogin(login, 2002),
      login.botToken
    );
    assert.equal(changed.telegramUserId, 2002);
    assert.equal(changed.isSigned, false);
  });

  it("makes a signed login of another account", async () => {
    const other = checkAsTelegramDocs(
      await loginOfAnotherAccount(login),
      login.botToken
    );
    assert.equal(other.isSigned, true);
    assert.notEqual(other.telegramUserId, login.telegramUserId);
  });
});
