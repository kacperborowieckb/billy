import { Console, DateTime, Duration, Effect, Exit } from "effect";

import { accessEndedText } from "../src/channels/telegram/invite-texts.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { settledDelivery } from "./delivery.ts";
import { pairedSocket } from "./device-chat.ts";
import { instanceUrlOf } from "./device-pairing.ts";
import { openDeviceSocket } from "./device-socket-client.ts";
import { fakeKeepPrefix } from "./fake-keep.ts";
import { startFakeMcpServer } from "./fake-mcp-http.ts";
import { fakeReminderPrefix } from "./fake-schedule.ts";
import { fakeZonePrefix } from "./fake-time-zone.ts";
import { flowCheck, startInviteStage, startOf } from "./invite-stage.ts";
import type { InviteStage } from "./invite-stage.ts";
import {
  addInvite,
  listInvites,
  removeFriend,
  renderInviteList,
  renderRemovedFriend,
  renderRestoredFriend,
  undoRemoval,
} from "./invite.ts";
import { localBindingsOf } from "./local-worker.ts";
import { addMcpConnection } from "./operator.ts";
import { storedOwnerData } from "./stored-owner-data.ts";
import type { StoredInStore } from "./stored-owner-data.ts";
import { waitUntilCountExceeds, waitUntilQuiet } from "./wait-until-quiet.ts";

const inviterName = "Alex";
const friendUserId = 636_363;
const otherUserId = 737_373;
const reminderText = "Water the plants";
const fileName = "lease.pdf";
const reminderPeriod = Duration.seconds(75);
const wholeSecondsPerStep = 1000;

interface JoinedPerson {
  readonly telegramUserId: number;
  readonly inviteId: string;
  readonly ownerId: string;
}

const textsTo = ({ fakes }: InviteStage, { telegramUserId }: JoinedPerson) =>
  fakes
    .sentTelegramMessages()
    .filter(({ chatId }) => chatId === telegramUserId)
    .map(({ text }) => text);

const quiet = ({ fakes }: InviteStage) =>
  waitUntilQuiet({
    count: () =>
      fakes.sentTelegramMessages().length + fakes.modelCalls().length,
    quietMillis: 3 * wholeSecondsPerStep,
    limitMillis: 30 * wholeSecondsPerStep,
  });

const join = Effect.fnUntraced(function* join(
  stage: InviteStage,
  friendLabel: string,
  telegramUserId: number
) {
  const { fakes, instance, write, press } = stage;
  const invite = yield* addInvite(instance, { friendLabel, inviterName });
  yield* write(telegramUserId, startOf(invite.link));
  const welcome = fakes.sentTelegramMessages().at(-1);
  const messageId = welcome?.messageId ?? 0;
  yield* press(telegramUserId, {
    messageId,
    joinData: welcome?.buttons?.[0]?.callback_data ?? "",
  });
  const { invites } = yield* listInvites(instance);
  const ownerId =
    invites.find(({ inviteId }) => inviteId === invite.inviteId)?.ownerId ?? "";
  yield* flowCheck("Join", ownerId !== "", renderInviteList({ invites }));
  yield* settledDelivery({
    ...instance,
    ownerId,
    messageId,
    timeout: "30 seconds",
  });
  return { telegramUserId, inviteId: invite.inviteId, ownerId };
});

const say = Effect.fnUntraced(function* say(
  stage: InviteStage,
  person: JoinedPerson,
  message: string | { readonly fileFields: object }
) {
  const text = typeof message === "string" ? message : "";
  const fileFields =
    typeof message === "string" ? undefined : message.fileFields;
  const before = textsTo(stage, person).length;
  yield* stage.write(person.telegramUserId, text, fileFields);
  yield* flowCheck(
    `Answer to "${text}"`,
    yield* waitUntilCountExceeds({
      count: () => textsTo(stage, person).length,
      above: before,
      limitMillis: 30 * wholeSecondsPerStep,
    }),
    "Billy sent nothing"
  );
  yield* Console.log(
    `  ${text || `[${fileName}]`} -> ${textsTo(stage, person).at(-1)}`
  );
});

const giveData = Effect.fnUntraced(function* giveData(
  stage: InviteStage,
  person: JoinedPerson
) {
  const { fakes, instance } = stage;
  const { ownerId, telegramUserId } = person;
  yield* say(stage, person, `${fakeKeepPrefix}the door code of ${ownerId}`);
  const bytes = Buffer.from("%PDF-1.4\nBT (Lease until May) Tj ET\n%%EOF");
  const fileId = `local-file-${telegramUserId}`;
  fakes.keepTelegramFile(fileId, bytes);
  yield* say(stage, person, {
    fileFields: {
      document: {
        file_id: fileId,
        file_name: fileName,
        mime_type: "application/pdf",
        file_size: bytes.byteLength,
      },
    },
  });
  yield* addMcpConnection({
    ...instance,
    ownerId,
    catalogId: testMcpCatalogId,
  });
  const { device } = yield* pairedSocket({ ...instance, ownerId });
  yield* Console.log(
    `  one connected service, one paired Device, Owner ${ownerId}`
  );
  return device;
});

const checkDevice = Effect.fnUntraced(function* checkDevice(
  { instance }: InviteStage,
  device: Effect.Success<ReturnType<typeof giveData>>,
  opens: boolean
) {
  const instanceUrl = yield* instanceUrlOf(instance.workerUrl);
  const opened = yield* openDeviceSocket(instanceUrl, device).pipe(
    Effect.scoped,
    Effect.exit
  );
  yield* flowCheck(
    "Device access",
    Exit.isSuccess(opened) === opens,
    `the socket ${Exit.isSuccess(opened) ? "opened" : "did not open"}`
  );
  yield* Console.log(`Paired Device: ${opens ? "connects" : "refused"}`);
});

const checkTexts = Effect.fnUntraced(function* checkTexts(
  step: string,
  actual: readonly string[],
  wanted: readonly string[]
) {
  yield* flowCheck(
    step,
    JSON.stringify(actual) === JSON.stringify(wanted),
    `Telegram got ${JSON.stringify(actual)}`
  );
  yield* Console.log(
    `${step}: ${actual.map((text) => `"${text}"`).join(", ") || "nothing"}`
  );
});

const remove = Effect.fnUntraced(function* remove(
  stage: InviteStage,
  friend: JoinedPerson
) {
  const before = textsTo(stage, friend).length;
  const removed = yield* removeFriend(stage.instance, friend.inviteId);
  yield* Console.log(renderRemovedFriend(removed));
  yield* checkTexts("Telegram got", textsTo(stage, friend).slice(before), [
    accessEndedText(inviterName),
  ]);
  return removed.deleteAt;
});

const staySilent = Effect.fnUntraced(function* staySilent(
  stage: InviteStage,
  friend: JoinedPerson
) {
  const sent = textsTo(stage, friend).length;
  const modelCalls = stage.fakes.modelCalls().length;
  yield* stage.write(friend.telegramUserId, "Are you there?");
  yield* Console.log(
    `Wait ${Duration.format(reminderPeriod)} of real time, past the Reminder`
  );
  yield* Effect.sleep(reminderPeriod);
  yield* checkTexts(
    "Sent to the friend after a message and a due Reminder",
    textsTo(stage, friend).slice(sent),
    []
  );
  yield* flowCheck(
    "Model calls",
    stage.fakes.modelCalls().length === modelCalls,
    `${stage.fakes.modelCalls().length - modelCalls} new calls`
  );
  yield* Console.log("Model calls for the friend: 0");
});

const undo = Effect.fnUntraced(function* undo(
  stage: InviteStage,
  friend: JoinedPerson
) {
  const before = textsTo(stage, friend).length;
  yield* Console.log(
    renderRestoredFriend(yield* undoRemoval(stage.instance, friend.inviteId))
  );
  yield* waitUntilCountExceeds({
    count: () => textsTo(stage, friend).length,
    above: before,
    limitMillis: 30 * wholeSecondsPerStep,
  });
  yield* quiet(stage);
  const texts = textsTo(stage, friend).slice(before);
  yield* flowCheck(
    "The overdue Reminder",
    texts.length === 1 && texts[0]?.includes(reminderText) === true,
    `Telegram got ${JSON.stringify(texts)}`
  );
  yield* Console.log(`The overdue Reminder arrives: "${texts[0]}"`);
});

const storedOf = ({ worker }: InviteStage, { ownerId }: JoinedPerson) =>
  storedOwnerData({ worker, ownerId });

const filled = (stored: readonly StoredInStore[]) =>
  stored.filter(({ items }) => items.length > 0);

const runCronAt = ({ worker }: InviteStage, at: DateTime.Utc) =>
  Console.log(`Cron run with the clock at ${DateTime.formatIso(at)}`).pipe(
    Effect.andThen(
      Effect.promise(() =>
        worker.scheduled({
          cron: "23 * * * *",
          scheduledTime: DateTime.toDate(at),
        })
      )
    )
  );

const directorySql = ({ worker }: InviteStage, sql: string) =>
  Effect.promise(async () => {
    const { DIRECTORY } = await localBindingsOf(worker);
    await DIRECTORY.prepare(sql).run();
  });

const failDeletionOnce = Effect.fnUntraced(function* failDeletionOnce(
  stage: InviteStage,
  friend: JoinedPerson,
  at: DateTime.Utc
) {
  yield* directorySql(
    stage,
    "CREATE TRIGGER fail_deletion BEFORE DELETE ON owners BEGIN SELECT RAISE(ABORT, 'the flow stops this deletion'); END"
  );
  yield* runCronAt(stage, at);
  yield* directorySql(stage, "DROP TRIGGER fail_deletion");
  const list = yield* listInvites(stage.instance);
  const removal = list.invites.find(
    ({ inviteId }) => inviteId === friend.inviteId
  )?.removal;
  yield* flowCheck(
    "The failed deletion is in the list",
    removal?.failedAttempts === 1 && removal.lastFailedStep === "directory",
    renderInviteList(list)
  );
  yield* Console.log(renderInviteList(list));
});

const showStores = (
  before: readonly StoredInStore[],
  after: readonly StoredInStore[]
) =>
  Console.log(
    [
      "Store of the storage manifest: items before -> after",
      ...filled(before).map(
        ({ store, items }) =>
          `  ${store}: ${items.length} -> ${after.find((entry) => entry.store === store)?.items.length}`
      ),
      `  ${before.length - filled(before).length} more stores: 0 -> 0`,
    ].join("\n")
  );

export const runRemovalFlow = Effect.gen(function* runRemovalFlowEffect() {
  const fakeMcp = yield* startFakeMcpServer();
  const stage = yield* startInviteStage({ MCP_TEST_SERVER_URL: fakeMcp.url });
  const { instance } = stage;

  yield* Console.log("\n== 1. Two friends join and give Billy data");
  const friend = yield* join(stage, "Robin", friendUserId);
  const other = yield* join(stage, "Sam", otherUserId);
  const device = yield* giveData(stage, friend);
  yield* giveData(stage, other);
  yield* say(stage, friend, `${fakeZonePrefix}Europe/Warsaw`);
  yield* say(stage, friend, `${fakeReminderPrefix}${reminderText}`);
  yield* flowCheck(
    "Set the Reminder",
    textsTo(stage, friend).at(-1)?.startsWith("Reminder set for") === true,
    `Billy said "${textsTo(stage, friend).at(-1)}"`
  );
  yield* quiet(stage);
  const otherBefore = yield* storedOf(stage, other);

  yield* Console.log("\n== 2. Remove Robin");
  yield* remove(stage, friend);
  yield* Console.log(renderInviteList(yield* listInvites(instance)));
  yield* checkDevice(stage, device, false);
  yield* staySilent(stage, friend);

  yield* Console.log("\n== 3. Undo");
  yield* undo(stage, friend);
  yield* checkDevice(stage, device, true);
  yield* say(stage, friend, "Hello again");
  yield* quiet(stage);

  yield* Console.log("\n== 4. Remove Robin again");
  const deleteAt = DateTime.makeUnsafe(yield* remove(stage, friend));
  const friendBefore = yield* storedOf(stage, friend);

  yield* Console.log("\n== 5. One minute before the deletion date");
  yield* runCronAt(stage, DateTime.subtract(deleteAt, { minutes: 1 }));
  yield* flowCheck(
    "Nothing is deleted early",
    JSON.stringify(yield* storedOf(stage, friend)) ===
      JSON.stringify(friendBefore),
    "the stored data changed"
  );
  yield* Console.log("The stored data did not change.");

  yield* Console.log("\n== 6. The deletion fails");
  yield* failDeletionOnce(
    stage,
    friend,
    DateTime.add(deleteAt, { minutes: 1 })
  );

  yield* Console.log("\n== 7. The next run deletes the rest");
  yield* runCronAt(stage, DateTime.add(deleteAt, { minutes: 61 }));
  const friendAfter = yield* storedOf(stage, friend);
  yield* showStores(friendBefore, friendAfter);
  yield* flowCheck(
    "Every store is empty",
    filled(friendAfter).length === 0,
    JSON.stringify(filled(friendAfter))
  );
  yield* Console.log(renderInviteList(yield* listInvites(instance)));

  yield* Console.log("\n== 8. Sam");
  yield* flowCheck(
    "The data of Sam",
    JSON.stringify(yield* storedOf(stage, other)) ===
      JSON.stringify(otherBefore),
    "the stored data of Sam changed"
  );
  yield* Console.log(
    `The data of Sam is the same in ${filled(otherBefore).length} stores that hold data.`
  );
  yield* say(stage, other, "Hello");
  yield* Console.log("\nResult: the removal flow passed.");
}).pipe(Effect.scoped);
