import { Schema } from "effect";

import {
  AnthropicMessagesBodySchema,
  anthropicMessageOf,
  chatCompletionOfMessages,
} from "../fake-anthropic-messages.ts";
import { fakeAssistantMessage } from "../fake-assistant-message.ts";
import { fakeBackgroundJobMessage } from "../fake-background-job.ts";
import { fakeCompactionMessage } from "../fake-compaction.ts";
import {
  instructionsAndContextOf,
  lastOwnerText,
  toolResultOf,
} from "../fake-completion.ts";
import { fakeExtractionMessage } from "../fake-extraction.ts";
import { purposeOf } from "../fake-model-purpose.ts";
import { fakeReviewOf } from "../fake-reviewer.ts";
import { silentWorkAnswerOf } from "../fake-silent-work-answer.ts";
import { fakeStyleWriterMessage } from "../fake-style-writer.ts";

const textOf = (content: unknown) =>
  typeof content === "string" ? content : JSON.stringify(content);

const toolCallMessage = (name: string, input: object) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-browser-${crypto.randomUUID().slice(0, 8)}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const documentationQuote =
  /^[^\n]*(?:reserved for documentation|examples? (?:domains? )?in documents|documentation purposes)[^\n]*$/imu;

const lookUpMove = (page: string) => {
  const quote = documentationQuote
    .exec(page.split("Title: ").at(-1) ?? "")?.[0]
    ?.trim();
  if (/iana\.org/u.test(page) && quote) {
    return toolCallMessage("finish", {
      result: "found",
      quotes: [quote.slice(0, 200)],
    });
  }
  const link =
    /\[(?<element>\d+)\][^\n]*(?:Learn more|More information)/iu.exec(page)
      ?.groups?.["element"];
  return link
    ? toolCallMessage("click", { element: Number(link) })
    : toolCallMessage("finish", { result: "not_found", quotes: [] });
};

const lookUpPrompt = "You look something up on public websites";

type Messages = ReturnType<typeof chatCompletionOfMessages>["messages"];

const messageOf = (
  body: unknown,
  purpose: ReturnType<typeof purposeOf>,
  messages: Messages
) => {
  if (purpose === "extraction") {
    return fakeExtractionMessage(body);
  }
  if (purpose === "review") {
    return fakeReviewOf(messages, undefined).message;
  }
  if (purpose === "style-writer") {
    return fakeStyleWriterMessage(messages);
  }
  if (purpose === "compaction") {
    return fakeCompactionMessage(messages, undefined);
  }
  return (
    silentWorkAnswerOf(purpose, messages) ??
    fakeBackgroundJobMessage(messages) ??
    fakeAssistantMessage(
      lastOwnerText(messages),
      toolResultOf(messages),
      instructionsAndContextOf(messages)
    )
  );
};

const answerOf = (body: unknown) => {
  const completion = chatCompletionOfMessages(
    Schema.decodeUnknownSync(AnthropicMessagesBodySchema)(body)
  );
  const { messages } = completion;
  const purpose = purposeOf(completion);
  const isLookUp = messages.some(
    ({ role, content }) =>
      role === "system" && textOf(content).startsWith(lookUpPrompt)
  );
  const message = isLookUp
    ? lookUpMove(textOf(messages.at(-1)?.content))
    : messageOf(body, purpose, messages);
  return {
    model: completion.model,
    purpose: isLookUp ? "look-up" : purpose,
    owner: lastOwnerText(messages).slice(0, 200),
    lookUpPage: isLookUp
      ? textOf(messages.at(-1)?.content).slice(-3000)
      : undefined,
    message: JSON.parse(
      JSON.stringify(message)
        .replaceAll("https://site.test/test-site/", "https://")
        .replaceAll(
          "Flats for at most 3000 zł",
          "What the example domains are for"
        )
        .replaceAll("pl-PL", "en-US")
    ),
  };
};

const ok = (result: unknown) => Response.json({ ok: true, result });

const telegramRoute = /^\/telegram\/bot(?<token>[^/]+)\/(?<method>\w+)$/u;

const TelegramJsonBodySchema = Schema.Record(Schema.String, Schema.Unknown);

const telegramBodyOf = async (request: Request) => {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("json")) {
    return Schema.decodeUnknownSync(TelegramJsonBodySchema)(
      await request.json()
    );
  }
  if (request.body === null) {
    return {};
  }
  return Object.fromEntries(
    [...(await request.formData())].map(([key, value]) => [
      key,
      typeof value === "string" ? value : `[file ${value.size} bytes]`,
    ])
  );
};

interface RoomStorage {
  readonly get: <Value = unknown>(key: string) => Promise<Value | undefined>;
  readonly put: {
    (key: string, value: unknown): Promise<void>;
    (entries: Record<string, unknown>): Promise<void>;
  };
  readonly delete: (key: string) => Promise<boolean>;
  readonly list: (options: {
    readonly prefix: string;
  }) => Promise<Map<string, unknown>>;
}

interface RoomState {
  readonly storage: RoomStorage;
}

export class Room {
  readonly ctx: RoomState;

  constructor(ctx: RoomState) {
    this.ctx = ctx;
  }

  async log(entry: object) {
    const n = ((await this.ctx.storage.get<number>("n")) ?? 100) + 1;
    await this.ctx.storage.put({
      n,
      [`log:${String(n).padStart(6, "0")}`]: {
        at: new Date().toISOString(),
        n,
        ...entry,
      },
    });
    return n;
  }

  async answerModel(request: Request) {
    const answer = answerOf(await request.json());
    const n = await this.log({
      kind: "model",
      purpose: answer.purpose,
      owner: answer.owner,
      page: answer.lookUpPage,
      answer: answer.message,
    });
    return Response.json(
      anthropicMessageOf({
        id: `msg-${n}`,
        model: answer.model,
        message: answer.message,
        usage: { inputTokens: 20, outputTokens: 5 } as never,
      })
    );
  }

  async answerBot(request: Request, token: string, method: string) {
    const [id = ""] = token.split(":");
    if (method === "getMe") {
      return ok({
        id: Number(id),
        is_bot: true,
        first_name: "Billy",
        username: `billy_test_${id}_bot`,
      });
    }
    if (method === "getWebhookInfo") {
      const hook = await this.ctx.storage.get<{ url?: string }>(`hook:${id}`);
      return ok({ url: hook?.url ?? "" });
    }
    const body = await telegramBodyOf(request);
    if (method === "setWebhook") {
      await this.ctx.storage.put(`hook:${id}`, {
        url: body["url"],
        secret: body["secret_token"],
      });
      await this.log({
        kind: "telegram",
        bot: id,
        method,
        body: { url: body["url"] },
      });
      return ok(true);
    }
    if (method === "deleteWebhook") {
      await this.ctx.storage.delete(`hook:${id}`);
      await this.log({ kind: "telegram", bot: id, method });
      return ok(true);
    }
    if (method === "sendChatAction") {
      return ok(true);
    }
    const n = await this.log({ kind: "telegram", bot: id, method, body });
    return ok(
      /^(?:send|edit)/u.test(method)
        ? { message_id: n, date: 0, chat: { id: body["chat_id"] } }
        : true
    );
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/log") {
      const entries = await this.ctx.storage.list({ prefix: "log:" });
      return Response.json([...entries.values()]);
    }
    if (url.pathname === "/hook") {
      const hook = await this.ctx.storage.get(
        `hook:${url.searchParams.get("bot")}`
      );
      return Response.json(hook ?? { url: "" });
    }
    if (url.pathname === "/anthropic/v1/models") {
      return Response.json({ data: [] });
    }
    if (url.pathname === "/anthropic/v1/messages") {
      return this.answerModel(request);
    }
    const route = telegramRoute.exec(url.pathname)?.groups;
    if (route === undefined) {
      return new Response("no", { status: 404 });
    }
    return this.answerBot(request, route["token"] ?? "", route["method"] ?? "");
  }
}

interface RoomStub {
  readonly fetch: (request: Request) => Promise<Response>;
}

interface RoomNamespace {
  readonly idFromName: (name: string) => unknown;
  readonly get: (id: unknown) => RoomStub;
}

interface StandInEnv {
  readonly ROOM: RoomNamespace;
  readonly ROOM_KEY: string;
}

export default {
  fetch(request: Request, env: StandInEnv) {
    const { pathname } = new URL(request.url);
    const isPrivate = pathname === "/log" || pathname === "/hook";
    if (isPrivate && request.headers.get("x-key") !== env.ROOM_KEY) {
      return new Response("no", { status: 403 });
    }
    return env.ROOM.get(env.ROOM.idFromName("room")).fetch(request);
  },
};
