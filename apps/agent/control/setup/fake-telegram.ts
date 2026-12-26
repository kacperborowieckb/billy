export interface FakeBot {
  readonly username: string;
  webhookUrl: string;
}

const botPath = /^\/bot(?<token>[^/]+)\/(?<method>\w+)$/u;

export const createFakeTelegram = (bots: Readonly<Record<string, FakeBot>>) => {
  const answer = ({ username, webhookUrl }: FakeBot, method: string) =>
    method === "getMe"
      ? { ok: true, result: { id: 1, is_bot: true, username } }
      : { ok: true, result: { url: webhookUrl } };
  return {
    botOf: (token: string) => bots[token],
    fetch: (request: Request) => {
      const { token = "", method = "" } =
        new URL(request.url).pathname.match(botPath)?.groups ?? {};
      const bot = bots[token];
      return bot === undefined
        ? Response.json(
            { ok: false, error_code: 401, description: "Unauthorized" },
            { status: 401 }
          )
        : Response.json(answer(bot, method));
    },
  };
};
