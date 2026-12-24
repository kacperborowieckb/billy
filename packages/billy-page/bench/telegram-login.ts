export interface TelegramLogin {
  readonly telegramUserId: number;
  readonly botToken: string;
  readonly signedAt: Date;
}

const encoder = new TextEncoder();

const keyWord = "WebAppData";

const oldLoginAgeMillis = 48 * 60 * 60 * 1000;

const hmac = async (key: BufferSource, text: string) =>
  crypto.subtle.sign(
    "HMAC",
    await crypto.subtle.importKey(
      "raw",
      key,
      { hash: "SHA-256", name: "HMAC" },
      false,
      ["sign"]
    ),
    encoder.encode(text)
  );

const hexOf = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

export const signTelegramFields = async (
  fields: Readonly<Record<string, string>>,
  botToken: string
) => {
  const checkedText = Object.keys(fields)
    .toSorted()
    .map((name) => `${name}=${fields[name]}`)
    .join("\n");
  const secret = await hmac(encoder.encode(keyWord), botToken);
  const hash = hexOf(await hmac(secret, checkedText));
  return new URLSearchParams({ ...fields, hash }).toString();
};

const userField = (telegramUserId: number) =>
  JSON.stringify({ id: telegramUserId, first_name: "Owner" });

export const validTelegramLogin = ({
  telegramUserId,
  botToken,
  signedAt,
}: TelegramLogin) =>
  signTelegramFields(
    {
      auth_date: String(Math.floor(signedAt.getTime() / 1000)),
      query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
      user: userField(telegramUserId),
    },
    botToken
  );

export const oldTelegramLogin = (login: TelegramLogin) =>
  validTelegramLogin({
    ...login,
    signedAt: new Date(login.signedAt.getTime() - oldLoginAgeMillis),
  });

export const changedTelegramLogin = async (
  login: TelegramLogin,
  claimedTelegramUserId: number
) => {
  const fields = new URLSearchParams(await validTelegramLogin(login));
  fields.set("user", userField(claimedTelegramUserId));
  return fields.toString();
};

export const loginOfAnotherAccount = (login: TelegramLogin) =>
  validTelegramLogin({ ...login, telegramUserId: login.telegramUserId + 1 });
