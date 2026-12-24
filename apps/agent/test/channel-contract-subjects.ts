import { openPagePath, pageIdParameter } from "@repo/contracts/billy-page";
import type { ServerFrame } from "@repo/contracts/device-socket";
import type {
  ShownApproval,
  ShownUndoButton,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Option } from "effect";

import {
  appConversationId,
  mobileChannelOf,
} from "../src/channels/app/mobile-channel.ts";
import type { ChannelName } from "../src/channels/channel-name.ts";
import type { Channel } from "../src/channels/channel.ts";
import {
  approvalPressDataOf,
  detailsPressDataOf,
} from "../src/channels/telegram/approval-press-data.ts";
import type { ApprovalPressData } from "../src/channels/telegram/approval-press-data.ts";
import { telegramChannelOf } from "../src/channels/telegram/telegram-channel.ts";
import { undoPressDataOf } from "../src/channels/telegram/undo-keyboard.ts";
import { recordedInTranscript } from "../src/channels/transcript-recorded-channel.ts";
import { DisplayTranscript } from "../src/display-transcript/display-transcript.ts";
import type { TranscriptSinks } from "../src/display-transcript/transcript-sinks.ts";
import { agentOf } from "./device-client.ts";
import {
  fakeTelegram,
  fakeTelegramApiUrl,
  fakeTelegramMessageIdAt,
} from "./fakes.ts";
import type { SentTelegramMessage } from "./fakes.ts";

export interface ShownDocument {
  readonly filename: string;
  readonly text: string;
}

export interface ShownOwnerProofLink {
  readonly label: string;
  readonly edgePath: string;
}

export interface ShownPressAnswer {
  readonly pressId: string;
  readonly notice?: string;
}

export interface ShownReaction {
  readonly channelMessageId: string;
  readonly emoji: string;
}

export interface OwnerView {
  readonly texts: () => Promise<readonly string[]>;
  readonly pressableApprovals: (
    channelMessageId: string
  ) => Promise<readonly string[]>;
  readonly answersFor: (
    channelMessageId: string,
    pendingApprovalId: string
  ) => Promise<readonly string[]>;
  readonly showsApprovalStatus: (
    channelMessageId: string,
    status: string
  ) => Promise<boolean>;
  readonly undoButtons: (
    channelMessageId: string
  ) => Promise<readonly ShownUndoButton[]>;
  readonly textOf: (channelMessageId: string) => Promise<string | undefined>;
  readonly buttonLabels: (
    channelMessageId: string
  ) => Promise<readonly string[]>;
  readonly documents: () => Promise<readonly ShownDocument[]>;
  readonly pictureCaptions: () => Promise<readonly string[]>;
  readonly pagesToOpen: () => Promise<readonly string[]>;
  readonly ownerProofLinks: () => Promise<readonly ShownOwnerProofLink[]>;
  readonly pressAnswers: () => readonly ShownPressAnswer[];
  readonly reactions: () => Promise<readonly ShownReaction[]>;
  readonly typingSignals: () => number;
}

export interface ChannelUnderContract {
  readonly name: ChannelName;
  readonly conversationId: string;
  readonly ownerMessageId: string;
  readonly use: <A>(
    run: (channel: Channel["Service"]) => Effect.Effect<A>
  ) => Promise<A>;
  readonly transcriptItems: () => Promise<readonly TranscriptItem[]>;
  readonly ownerSees: OwnerView;
}

export interface ChannelSubject {
  readonly name: ChannelName;
  readonly underContract: (ownerId: string) => ChannelUnderContract;
}

const withSinks = async <A>(
  ownerId: string,
  frames: ServerFrame[],
  run: (sinks: TranscriptSinks) => Effect.Effect<A>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      DisplayTranscript.use((transcript) =>
        run({
          transcript,
          sockets: {
            notify: (frame) =>
              Effect.sync(() => {
                frames.push(frame);
              }),
          },
        })
      )
    )
  );

const transcriptItemsOf = (ownerId: string) =>
  withSinks(ownerId, [], ({ transcript }) =>
    transcript.page({ _tag: "ReadNewest" }).pipe(
      Effect.map(({ items }) => items),
      Effect.orDie
    )
  );

const textsOf = (items: readonly TranscriptItem[]) =>
  items.flatMap((item) => (item._tag === "BillyText" ? [item.text] : []));

const isOpen = (approval: ShownApproval) => approval.status === undefined;

const choiceAnswersOf = (choiceLabels: readonly string[]) =>
  choiceLabels.map((_, choice) => `choose${choice}`);

const appAnswersOf = (approval: ShownApproval): readonly string[] => {
  if (!isOpen(approval)) {
    return [];
  }
  if (approval.serverQuestion !== undefined) {
    return [
      ...choiceAnswersOf(approval.serverQuestion.choiceLabels),
      "decline",
    ];
  }
  if (approval.proposal !== undefined) {
    return [
      ...choiceAnswersOf(approval.proposal.choiceLabels),
      ...(approval.proposal.offersReject ? ["reject"] : []),
      ...(approval.proposal.offersDetails ? ["details"] : []),
    ];
  }
  return ["approve", "reject", "details"];
};

type ApprovalMessageItem = Extract<
  TranscriptItem,
  { readonly _tag: "BillyApprovals" | "ApprovalsEdited" }
>;

const isApprovalMessageOf =
  (itemId: string) =>
  (item: TranscriptItem): item is ApprovalMessageItem =>
    (item._tag === "BillyApprovals" && item.itemId === itemId) ||
    (item._tag === "ApprovalsEdited" && item.editsItemId === itemId);

const newestApprovalsOf = (
  items: readonly TranscriptItem[],
  itemId: string
): readonly ShownApproval[] =>
  items.findLast(isApprovalMessageOf(itemId))?.approvals ?? [];

const newestTextOf = (items: readonly TranscriptItem[], itemId: string) =>
  items.findLast(
    (
      item
    ): item is Extract<
      TranscriptItem,
      { readonly _tag: "BillyText" | "BillyTextEdited" }
    > =>
      (item._tag === "BillyText" && item.itemId === itemId) ||
      (item._tag === "BillyTextEdited" && item.editsItemId === itemId)
  );

const appSubject: ChannelSubject = {
  name: "app",
  underContract: (ownerId) => {
    const frames: ServerFrame[] = [];
    const transcriptItems = () => transcriptItemsOf(ownerId);
    return {
      name: "app",
      conversationId: appConversationId,
      ownerMessageId: crypto.randomUUID(),
      use: (run) =>
        withSinks(ownerId, frames, (sinks) => run(mobileChannelOf(sinks))),
      transcriptItems,
      ownerSees: {
        texts: async () => textsOf(await transcriptItems()),
        undoButtons: async (channelMessageId) =>
          newestTextOf(await transcriptItems(), channelMessageId)
            ?.undoButtons ?? [],
        textOf: async (channelMessageId) =>
          newestTextOf(await transcriptItems(), channelMessageId)?.text,
        pressableApprovals: async (channelMessageId) =>
          newestApprovalsOf(await transcriptItems(), channelMessageId)
            .filter(isOpen)
            .map(({ pendingApprovalId }) => pendingApprovalId),
        answersFor: async (channelMessageId, pendingApprovalId) =>
          newestApprovalsOf(await transcriptItems(), channelMessageId)
            .filter(
              (approval) => approval.pendingApprovalId === pendingApprovalId
            )
            .flatMap(appAnswersOf),
        showsApprovalStatus: async (channelMessageId, status) =>
          newestApprovalsOf(await transcriptItems(), channelMessageId).some(
            (approval) => approval.status === status
          ),
        buttonLabels: () => Promise.resolve([]),
        documents: async () => {
          const items = await transcriptItems();
          return withSinks(ownerId, [], ({ transcript }) =>
            Effect.forEach(
              items.flatMap((item) =>
                item._tag === "BillyDocument" ? [item.itemId] : []
              ),
              (itemId) =>
                transcript.document(itemId).pipe(Effect.map(Option.toArray))
            ).pipe(
              Effect.map((found) =>
                found.flat().map(({ filename, text }) => ({ filename, text }))
              ),
              Effect.orDie
            )
          );
        },
        pictureCaptions: async () => {
          const items = await transcriptItems();
          return items.flatMap((item) =>
            item._tag === "BillyDocument" && item.caption !== undefined
              ? [item.caption]
              : []
          );
        },
        pagesToOpen: async () => {
          const items = await transcriptItems();
          return items.flatMap((item) =>
            item._tag === "BillyDocument" && item.pageId !== undefined
              ? [item.pageId]
              : []
          );
        },
        ownerProofLinks: async () => {
          const items = await transcriptItems();
          return items.flatMap((item) =>
            item._tag === "BillyOwnerProofLink"
              ? [{ label: item.label, edgePath: item.edgePath }]
              : []
          );
        },
        pressAnswers: () =>
          frames.flatMap((frame) =>
            frame._tag === "PressAnswered"
              ? [
                  {
                    pressId: frame.pressId,
                    ...(frame.notice === undefined
                      ? {}
                      : { notice: frame.notice }),
                  },
                ]
              : []
          ),
        reactions: async () => {
          const items = await transcriptItems();
          return items.flatMap((item) =>
            item._tag === "BillyReaction"
              ? [
                  {
                    channelMessageId: item.reactsToChannelMessageId,
                    emoji: item.emoji,
                  },
                ]
              : []
          );
        },
        typingSignals: () =>
          frames.filter((frame) => frame._tag === "Typing").length,
      },
    };
  },
};

const openPageAddress = `${env.EDGE_PUBLIC_URL}${openPagePath}?${pageIdParameter}=`;

const telegramConversationId = "590001";

const keyboardOf = (message: SentTelegramMessage["body"]) =>
  message.reply_markup?.inline_keyboard.flat() ?? [];

const newestTelegramBodyOf = (channelMessageId: string) => {
  const edit = fakeTelegram.edits.findLast(
    ({ body }) =>
      (body as { readonly message_id?: number }).message_id ===
      Number(channelMessageId)
  );
  if (edit !== undefined) {
    return edit.body;
  }
  return fakeTelegram.sent.find(
    (_, index) => String(fakeTelegramMessageIdAt(index)) === channelMessageId
  )?.body;
};

const keyboardOfId = (channelMessageId: string) => {
  const body = newestTelegramBodyOf(channelMessageId);
  return body === undefined ? [] : keyboardOf(body);
};

interface TelegramPress {
  readonly pendingApprovalId: string;
  readonly answer: string;
}

const answerOfPress = ({
  pendingApprovalId,
  answer,
  choice,
}: ApprovalPressData): TelegramPress => ({
  pendingApprovalId,
  answer: `${answer}${choice ?? ""}`,
});

const pressOfCallbackData = (data: string): TelegramPress | undefined => {
  const press = approvalPressDataOf(data);
  if (press !== undefined) {
    return answerOfPress(press);
  }
  const detailsOf = detailsPressDataOf(data);
  return detailsOf === undefined
    ? undefined
    : { pendingApprovalId: detailsOf, answer: "details" };
};

const pressesIn = (
  body: SentTelegramMessage["body"] | undefined
): readonly TelegramPress[] =>
  body === undefined
    ? []
    : keyboardOf(body).flatMap(({ callback_data }) => {
        const press =
          callback_data === undefined
            ? undefined
            : pressOfCallbackData(callback_data);
        return press === undefined ? [] : [press];
      });

const telegramSubject: ChannelSubject = {
  name: "telegram",
  underContract: (ownerId) => {
    const transcriptItems = () => transcriptItemsOf(ownerId);
    const adapter = recordedInTranscript(
      telegramChannelOf({
        apiUrl: fakeTelegramApiUrl,
        botToken: env.TELEGRAM_BOT_TOKEN,
        edgeUrl: env.EDGE_PUBLIC_URL,
        fetch: fakeTelegram.fetch,
      })
    );
    return {
      name: "telegram",
      conversationId: telegramConversationId,
      ownerMessageId: "401",
      use: (run) => withSinks(ownerId, [], (sinks) => run(adapter(sinks))),
      transcriptItems,
      ownerSees: {
        texts: () =>
          Promise.resolve(fakeTelegram.sent.map(({ body }) => body.text)),
        undoButtons: (channelMessageId) =>
          Promise.resolve(
            keyboardOfId(channelMessageId).flatMap((button) => {
              const receiptItemId =
                button.callback_data === undefined
                  ? undefined
                  : undoPressDataOf(button.callback_data);
              return receiptItemId === undefined
                ? []
                : [{ receiptItemId, label: button.text }];
            })
          ),
        textOf: (channelMessageId) =>
          Promise.resolve(newestTelegramBodyOf(channelMessageId)?.text),
        pressableApprovals: (channelMessageId) =>
          Promise.resolve([
            ...new Set(
              pressesIn(newestTelegramBodyOf(channelMessageId))
                .filter(({ answer }) => answer !== "details")
                .map(({ pendingApprovalId }) => pendingApprovalId)
            ),
          ]),
        answersFor: (channelMessageId, pendingApprovalId) =>
          Promise.resolve(
            pressesIn(newestTelegramBodyOf(channelMessageId))
              .filter((press) => press.pendingApprovalId === pendingApprovalId)
              .map(({ answer }) => answer)
          ),
        showsApprovalStatus: (channelMessageId, status) =>
          Promise.resolve(
            newestTelegramBodyOf(channelMessageId)?.text.includes(status) ??
              false
          ),
        buttonLabels: (channelMessageId) => {
          const body = newestTelegramBodyOf(channelMessageId);
          return Promise.resolve(
            body === undefined ? [] : keyboardOf(body).map(({ text }) => text)
          );
        },
        documents: () =>
          Promise.resolve(
            fakeTelegram.documents.map(({ filename, text }) => ({
              filename,
              text,
            }))
          ),
        pictureCaptions: () =>
          Promise.resolve(
            fakeTelegram.photos.map(({ caption }) => caption ?? "")
          ),
        pagesToOpen: () =>
          Promise.resolve(
            fakeTelegram.photos.flatMap(({ buttons = [] }) =>
              buttons.flatMap(({ web_app }) =>
                web_app?.url.startsWith(openPageAddress) === true
                  ? [web_app.url.slice(openPageAddress.length)]
                  : []
              )
            )
          ),
        ownerProofLinks: () =>
          Promise.resolve(
            fakeTelegram.sent.flatMap(({ body }) =>
              keyboardOf(body).flatMap((button) =>
                button.login_url === undefined
                  ? []
                  : [
                      {
                        label: button.text,
                        edgePath: button.login_url.url.slice(
                          env.EDGE_PUBLIC_URL.length
                        ),
                      },
                    ]
              )
            )
          ),
        pressAnswers: () =>
          fakeTelegram.pressAnswers.map(({ callback_query_id, text }) => ({
            pressId: callback_query_id,
            ...(text === undefined ? {} : { notice: text }),
          })),
        reactions: () =>
          Promise.resolve(
            fakeTelegram.reactions.map(({ messageId, emoji }) => ({
              channelMessageId: String(messageId),
              emoji,
            }))
          ),
        typingSignals: () =>
          fakeTelegram.chatActions.filter(({ action }) => action === "typing")
            .length,
      },
    };
  },
};

export const channelSubjects: readonly ChannelSubject[] = [
  telegramSubject,
  appSubject,
];
