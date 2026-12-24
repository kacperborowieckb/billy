import { Console, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";

import { ChatTargetIncomplete } from "./chat-target-incomplete.ts";
import { chatThroughDevice } from "./device-chat.ts";
import {
  listDevices,
  renderDeviceList,
  revokeDevice,
} from "./device-management.ts";
import {
  instanceUrlOf,
  makePairingCode,
  renderPairingCode,
} from "./device-pairing.ts";
import { showThroughDevice } from "./device-show.ts";
import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "./operator.ts";

const devicePair = Command.make(
  "pair",
  {
    owner: Flag.String("owner").pipe(Flag.withDescription("The Owner Id")),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
    instanceUrl: Flag.String("instance-url").pipe(
      Flag.withDescription(
        "The Instance URL that the app opens, as an origin. The default is --url. For a local Worker and an iPhone, give an address that the phone can reach, for example http://192.168.1.20:8787."
      ),
      Flag.optional
    ),
  },
  ({ owner: ownerId, url, instanceUrl }) =>
    Effect.gen(function* devicePairCommand() {
      const target = yield* instanceUrlOf(
        Option.getOrElse(instanceUrl, () => url)
      );
      const token = yield* operatorTokenFor(url);
      const pairingCode = yield* makePairingCode({
        workerUrl: url,
        token,
        ownerId,
      });
      yield* Console.log(renderPairingCode(target, pairingCode));
    })
).pipe(
  Command.withDescription(
    `Make a one-time pairing code for an Owner through the Worker's Operator route, and print it as a link and a QR code for the Billy app. The code is valid for 10 minutes. ${operatorTokenSource}`
  )
);

const ownerFlag = Flag.String("owner").pipe(
  Flag.withDescription("The Owner Id")
);

const urlFlag = Flag.String("url").pipe(
  Flag.withDescription("The Worker URL"),
  Flag.withDefault(localWorkerUrl)
);

const deviceList = Command.make(
  "list",
  { owner: ownerFlag, url: urlFlag },
  ({ owner: ownerId, url }) =>
    Effect.gen(function* deviceListCommand() {
      const token = yield* operatorTokenFor(url);
      const list = yield* listDevices({ workerUrl: url, token, ownerId });
      yield* Console.log(renderDeviceList(list));
    })
).pipe(
  Command.withDescription(
    `List the paired Devices of an Owner through the Worker's Operator route: the Device id, the device name, and the time of the pair. ${operatorTokenSource}`
  )
);

const deviceRevoke = Command.make(
  "revoke",
  {
    owner: ownerFlag,
    device: Flag.String("device").pipe(
      Flag.withDescription("The Device id from device list")
    ),
    url: urlFlag,
  },
  ({ owner: ownerId, device: deviceId, url }) =>
    Effect.gen(function* deviceRevokeCommand() {
      const token = yield* operatorTokenFor(url);
      const { revoked } = yield* revokeDevice(
        { workerUrl: url, token, ownerId },
        deviceId
      );
      yield* Console.log(
        `Revoked ${revoked}. Its open socket is closed, its next connect is refused, and the app clears its copy of the chat.`
      );
    })
).pipe(
  Command.withDescription(
    `Revoke one Device of an Owner through the Worker's Operator route. The Directory deletes the Device, and the Personal Agent closes its open socket. ${operatorTokenSource}`
  )
);

const deviceShow = Command.make(
  "show",
  {
    owner: ownerFlag,
    url: urlFlag,
    details: Flag.Boolean("details").pipe(
      Flag.withDescription(
        "Press Details on the newest Approval message, and print the details file."
      ),
      Flag.withDefault(false)
    ),
    approve: Flag.Boolean("approve").pipe(
      Flag.withDescription(
        "Press the first Approve or first Choice button of the newest Approval message, and wait for the edit of that message."
      ),
      Flag.withDefault(false)
    ),
    press: Flag.String("press").pipe(
      Flag.withDescription(
        'Press the newest button with this label under a message of Billy, for example "Stop".'
      ),
      Flag.optional
    ),
  },
  ({ owner: ownerId, url, details, approve, press }) =>
    Effect.gen(function* deviceShowCommand() {
      const report = yield* showThroughDevice({
        workerUrl: url,
        ownerId,
        details,
        approve,
        press: Option.getOrUndefined(press),
      });
      yield* Console.log(report);
    })
).pipe(
  Command.withDescription(
    "Pair a Device and print the newest page of the Display transcript, with no new text of the Owner. With --press, --details, or --approve, it first presses that button."
  )
);

const deviceChat = Command.make(
  "chat",
  {
    message: Flag.String("message").pipe(
      Flag.withDescription(
        "The Owner's text in the app. Repeat the flag to send several texts in order; each waits for Billy's answer."
      ),
      Flag.atLeast(1)
    ),
    attach: Flag.String("attach").pipe(
      Flag.withDescription(
        "A PDF, JPEG, or PNG file to upload as the app does. The first --message is its caption."
      ),
      Flag.optional
    ),
    contains: Flag.String("contains").pipe(
      Flag.withDescription(
        "Text that the last answer in the app must contain."
      ),
      Flag.optional
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription(
        "The Worker URL of a running Instance. With it, the command pairs a new Device for --owner on that Instance, with the Operator token as owner add reads it, and sends real texts. Without it, the command starts a local Worker with fakes."
      ),
      Flag.optional
    ),
    owner: Flag.String("owner").pipe(
      Flag.withDescription("The Owner Id on the Instance at --url"),
      Flag.optional
    ),
    sendTwice: Flag.Boolean("send-twice").pipe(
      Flag.withDescription(
        "Send each text twice with one client message id, as the app does after a lost answer, to see one Event and one Turn."
      ),
      Flag.withDefault(false)
    ),
    approve: Flag.Boolean("approve").pipe(
      Flag.withDescription(
        "After the last text, press the first Approve or first Choice button of the newest Approval message in the app, as the app does, and wait for the edit of that message. With --send-twice, the press goes twice with one press id."
      ),
      Flag.withDefault(false)
    ),
    progress: Flag.Boolean("progress").pipe(
      Flag.withDescription(
        "After each text and after the press, send ReadProgress as the Progress screen of the app does, and print each Routine with the windows of its pinned Metrics."
      ),
      Flag.withDefault(false)
    ),
    mcp: Flag.Boolean("mcp").pipe(
      Flag.withDescription(
        "For a local Worker: start the fake MCP server and add its Connection to the Owner."
      ),
      Flag.withDefault(false)
    ),
    always: Flag.Boolean("always").pipe(
      Flag.withDescription(
        'After the last text, press "Always for <bounds>" on the newest Approval message, in place of --approve.'
      ),
      Flag.withDefault(false)
    ),
    grants: Flag.Boolean("grants").pipe(
      Flag.withDescription(
        'After the press, send ReadGrants as the "Allowed without asking" screen of the app does, and print each live Grant.'
      ),
      Flag.withDefault(false)
    ),
    afterRevoke: Flag.String("after-revoke").pipe(
      Flag.withDescription(
        "After the press, revoke each live Grant as the Revoke button of that screen does, then send this text. Repeat the flag to send several texts."
      ),
      Flag.atLeast(0)
    ),
    press: Flag.String("press").pipe(
      Flag.withDescription(
        "After the texts, press the newest button with this label under a text of Billy, for example 'Show me', and print the notice."
      ),
      Flag.optional
    ),
    waitPictures: Flag.Int("wait-pictures").pipe(
      Flag.withDescription(
        "Before the transcript is printed, wait until its newest page has this number of files of Billy, for example the pictures of a Background Job."
      ),
      Flag.withDefault(0)
    ),
    openPage: Flag.Boolean("open-page").pipe(
      Flag.withDescription(
        "At the end, open the page of the newest page card as the app does: the page list, the last values, and the current value of each source. Then revoke this Device and print the refusals."
      ),
      Flag.withDefault(false)
    ),
    openPageOut: Flag.String("open-page-out").pipe(
      Flag.withDescription(
        "With --open-page, also draw the page in the web view of the app in Google Chrome with the page bench, and write picture.png and report.json to this folder."
      ),
      Flag.optional
    ),
    share: Flag.Boolean("share").pipe(
      Flag.withDescription(
        "With --open-page, share the page as a PDF, a picture, and a CSV with the values that it shows, print what the share sheet gets, and write the copies to the folder of --open-page-out. Google Chrome on this machine draws them in place of Browser Run."
      ),
      Flag.withDefault(false)
    ),
    sayAboutPage: Flag.String("say-about-page").pipe(
      Flag.withDescription(
        "With --open-page, then send this text, for example 'remove the second one', 'undo that', or 'delete that page'. Repeat the flag to send several texts in order. After each text it prints what the page of the first card shows. Use it with the message 'job: page'."
      ),
      Flag.atLeast(0)
    ),
  },
  ({
    message,
    attach,
    contains,
    sendTwice,
    approve,
    progress,
    mcp,
    always,
    grants,
    afterRevoke,
    press,
    waitPictures,
    openPage,
    openPageOut,
    share,
    sayAboutPage,
    url,
    owner,
  }) =>
    Effect.gen(function* deviceChatCommand() {
      if (Option.isSome(url) !== Option.isSome(owner)) {
        return yield* new ChatTargetIncomplete({
          message:
            "Give --url and --owner together, or neither for a local Worker.",
        });
      }
      const report = yield* chatThroughDevice({
        messages: message,
        attach: Option.getOrUndefined(attach),
        contains: Option.getOrUndefined(contains),
        sendTwice,
        approve,
        progress,
        mcp,
        always,
        grants,
        afterRevoke,
        press: Option.getOrUndefined(press),
        waitPictures,
        openPage,
        openPageOut: Option.getOrUndefined(openPageOut),
        share,
        sayAboutPage,
        target: Option.zipWith(url, owner, (workerUrl, ownerId) => ({
          workerUrl,
          ownerId,
        })),
      });
      yield* Console.log(report);
    })
).pipe(
  Command.withDescription(
    "Pair a Device with a one-time code, send each text over the device socket as the app does, and print Billy's answer from the Display transcript. With --approve, it then presses the newest Approval message. With no --url, it starts a local Worker with temporary storage, a fake Telegram API, and a fake model. With --url and --owner, it uses that running Instance."
  )
);

export const device = Command.make("device").pipe(
  Command.withDescription("Manage the Devices of the Owners of an Instance"),
  Command.withSubcommands([
    devicePair,
    deviceList,
    deviceRevoke,
    deviceChat,
    deviceShow,
  ])
);
