import { Console, Effect, Option } from "effect";
import { Flag, Command } from "effect/cli";

import { siteSwitches } from "../browser-trial/booking-site/booking-record.ts";
import { scriptedReviewChoices, scriptedReviewOf } from "./fake-reviewer.ts";
import { liveViewFlags } from "./live-view.ts";
import { chromeSites } from "./request-chrome.ts";
import { requestReply } from "./request.ts";
import { reminderCheckModes } from "./worker-main.ts";

export const request = Command.make(
  "request",
  {
    contains: Flag.String("contains").pipe(
      Flag.withDescription(
        "Text that the reply must contain. Leave it out to only show what the agent sent, for example no send for small talk."
      ),
      Flag.optional
    ),
    message: Flag.String("message").pipe(
      Flag.withDescription(
        "The Owner's text message. Repeat the flag to send several messages in order."
      ),
      Flag.atLeast(0)
    ),
    waitForLaterMessage: Flag.Boolean("wait-for-later-message").pipe(
      Flag.withDescription(
        "When the last reply lacks the --contains text, wait up to 100 seconds for a later message from the agent that contains it, for example a Reminder. Without --contains, wait for the next later message, and fail when none comes."
      ),
      Flag.withDefault(false)
    ),
    burst: Flag.Boolean("burst").pipe(
      Flag.withDescription(
        "Send every message at once, within the Quiet Gap, and wait for the one outcome of the Burst on the newest message."
      ),
      Flag.withDefault(false)
    ),
    forward: Flag.String("forward").pipe(
      Flag.withDescription(
        "Send this text as a forwarded message in one Burst with the last message, so that Turn is untrusted and the reviewer checks its changes."
      ),
      Flag.optional
    ),
    forwardFirst: Flag.Boolean("forward-first").pipe(
      Flag.withDescription(
        "Send the --forward text alone, before the first message, so it is its own untrusted Turn and each later Turn has an untrusted row in its history."
      ),
      Flag.withDefault(false)
    ),
    replyToPreviousReply: Flag.Boolean("reply-to-previous-reply").pipe(
      Flag.withDescription(
        "Send the last message as a reply to the first text message that the agent sent for the message before it, so the Telegram update has reply_to_message. It needs an earlier message that the agent answers with text, and no --burst."
      ),
      Flag.withDefault(false)
    ),
    review: Flag.Literals("review", scriptedReviewChoices).pipe(
      Flag.withDescription(
        "The answer of the fake reviewer to the next review. Repeat the flag, one for each review in order. After the last one, the fake reviewer uses its default answer."
      ),
      Flag.atLeast(0)
    ),
    logValues: Flag.String("log-values").pipe(
      Flag.withDescription(
        "The JSON entry values of the next message 'routine op: log|<name>||<Owner words>' (the JSON part is empty). The fake model logs these values, but they are not in the message, so the Owner words of that Turn do not hold them. Use it to prove how code finds a value in the Owner words. Repeat the flag, one for each such message in order."
      ),
      Flag.atLeast(0)
    ),
    failures: Flag.Boolean("failures").pipe(
      Flag.withDescription(
        "After the messages, print the failed Turns of the Owner through the Operator route, as the failures command does. A message that starts with 'model unavailable: ' makes the fake model answer HTTP 429."
      ),
      Flag.withDefault(false)
    ),
    traces: Flag.Boolean("traces").pipe(
      Flag.withDescription(
        "After the messages, print the newest 20 Traces of the Owner through the Operator route, as trace --last 20 does."
      ),
      Flag.withDefault(false)
    ),
    mcp: Flag.Boolean("mcp").pipe(
      Flag.withDescription(
        "Start a fake MCP server, add the test-only MCP Connection for the Owner through the MCP Hub, and let the fake model find and read its tools. Use it with a message that starts with 'mcp: '."
      ),
      Flag.withDefault(false)
    ),
    mcpReworded: Flag.Boolean("mcp-reworded").pipe(
      Flag.withDescription(
        "After the Connections are added, the fake MCP server changes only the words of its tool descriptions. Use it with --mcp and a message that starts with 'mcp: ', to see the call run after one automatic re-pin."
      ),
      Flag.withDefault(false)
    ),
    pairPhone: Flag.Boolean("pair-phone").pipe(
      Flag.withDescription(
        "Set EDGE_PUBLIC_URL, then follow the Connect your phone button through the Edge: sign a Telegram login of the Owner, open /app/connect, ask for the code twice with the same login, and pair a Device with the code from the page twice. Use it with the message 'connect phone'."
      ),
      Flag.withDefault(false)
    ),
    pairPhonePage: Flag.String("pair-phone-page").pipe(
      Flag.withDescription(
        "With --pair-phone, write the HTML of the pairing code page to this file."
      ),
      Flag.optional
    ),
    openPage: Flag.Boolean("open-page").pipe(
      Flag.withDescription(
        "Set EDGE_PUBLIC_URL, then open the newest page card at the end as Telegram does: get the page, sign the login data of the Owner, read the last values and the current value of each source, and try old login data, changed login data, and the login data of another account. It prints the number of model calls that the open made. Use it with a message that starts with 'page: ' or is 'hostile page'."
      ),
      Flag.withDefault(false)
    ),
    openPageOut: Flag.String("open-page-out").pipe(
      Flag.withDescription(
        "With --open-page, also open the page in Google Chrome with the page bench, and write picture.png and report.json to this folder."
      ),
      Flag.optional
    ),
    liveView: Flag.Boolean("live-view").pipe(
      Flag.withDescription(
        "Set EDGE_PUBLIC_URL, then open the live view of the first job that has a Show me button, as Telegram does, and watch it until the job ends. It prints each line of the view and the numbers of its pictures. Use it with a message such as 'job: browser' or 'job: form'."
      ),
      Flag.withDefault(false)
    ),
    liveViewOut: liveViewFlags.out,
    liveViewZoom: liveViewFlags.zoom,
    liveViewStopAt: liveViewFlags.stopAt,
    share: Flag.Boolean("share").pipe(
      Flag.withDescription(
        "With --open-page, share the page as a PDF, a picture, and a CSV with the values that it shows, print the documents that Telegram got, and write the copies to the folder of --open-page-out. Google Chrome on this machine draws them in place of Browser Run."
      ),
      Flag.withDefault(false)
    ),
    sayAboutPage: Flag.String("say-about-page").pipe(
      Flag.withDescription(
        "With --open-page, tap Ask Billy about this page in the Mini App, then send this text, for example 'remove the second one', 'undo that', or 'delete that page'. Repeat the flag to send several texts in order. After each text it prints what the page of the first card shows. Use it with the message 'job: page'."
      ),
      Flag.atLeast(0)
    ),
    approve: Flag.Boolean("approve").pipe(
      Flag.withDescription(
        "After the messages, press Approve or the first Choice on the newest message with such a button, wait for the message edit and for the sends to stop, and print the edit, the sends or none, and the fake MCP server calls before and after. Use it with --mcp and a message that starts with 'task: propose page: ', or with a message that starts with 'offer drop: ' or 'offer menu: '."
      ),
      Flag.withDefault(false)
    ),
    choice: Flag.String("choice").pipe(
      Flag.withDescription(
        "Like --approve, but press the button with this label on the newest message that has it, for example Later or Tomorrow on a Check-in."
      ),
      Flag.optional
    ),
    afterPress: Flag.String("after-press").pipe(
      Flag.withDescription(
        "With --approve or --choice, send this message after the press, wait for the reply, and print it with its buttons and the fake MCP server calls. The flag repeats. 'attach: <path>' sends a file; 'wait-seconds: <number>' waits that long and prints the model requests and the messages that came; 'wait-message: <text>' waits for a message with this text since the last sent step, for example of a Trigger Turn; 'press: <label>' presses a shown button and prints the edit or the document; 'press first: <label>' presses it on the first message that had it, for example on a withdrawn card; 'site-switch: <name>' turns on a switch of the booking site; 'wait-edit: <seconds>' waits for the next message edit, for example of an Outbox send; 'night' runs the Night Review now, on the Eval Worker; 'look' runs a Quiet Look now, 'look after days: <number>' first moves the goal messages and looks that many days into the past, 'night after days: <number>' does the same and then runs the Night Review and prints the label of each piece of self-started help, and 'calendar event: <title>' adds an event in 3 days to a fake Google Calendar (these run on their own Worker, not with 'night'). Example: --mcp --choice 'Always for anna@example.com' --after-press 'mcp-send: anna@example.com|see you' --after-press 'wait-edit: 30'."
      ),
      Flag.atLeast(0)
    ),
    inputTokens: Flag.Int("input-tokens").pipe(
      Flag.withDescription(
        "The input tokens that the fake model reports for each Turn call, as if the system text and the tool definitions were that large. It prints the Compaction calls. This number never starts a Compaction."
      ),
      Flag.optional
    ),
    historyTokens: Flag.Int("history-tokens").pipe(
      Flag.withDescription(
        "First send one long message of this estimated size, so the stored history is that large. Above compactionHistoryTokenLimit (30000), the next message starts a Compaction after its Delivery, and the command waits for the Compaction call and prints it. Use it with no --burst."
      ),
      Flag.optional
    ),
    historyTokensAfter: Flag.Int("history-tokens-after").pipe(
      Flag.withDescription(
        "Send the long message of --history-tokens after this many --message messages, not first. Its Delivery then starts a Compaction of those earlier messages, and the next message starts a Compaction of the long message. The command waits for each of these Compaction calls. A number above the count of messages sends the long message last."
      ),
      Flag.withDefault(0)
    ),
    summaryTokens: Flag.Int("summary-tokens").pipe(
      Flag.withDescription(
        "The output tokens and the size of the Summary that the fake model answers to a Compaction call. Use a number above maxSummaryTokens to see the Summary refused. Use it with --history-tokens."
      ),
      Flag.optional
    ),
    modelRequest: Flag.Boolean("model-request").pipe(
      Flag.withDescription(
        "At the end, print the newest model request of the agent. It shows the model, the system text, and each row of the request. The rows are the Conversation history, the context blocks, the new input, and the steps of the Turn. Each text, tool call, and tool result is one line. Reviewer, style writer, judge, and Compaction requests do not count."
      ),
      Flag.withDefault(false)
    ),
    metrics: Flag.Boolean("metrics").pipe(
      Flag.withDescription(
        "After the messages, print the Operator metric data points that the local Worker wrote (the index, each blob, and each double). The local Worker sends them to the command in place of the Analytics Engine dataset."
      ),
      Flag.withDefault(false)
    ),
    workerLogs: Flag.Boolean("worker-logs").pipe(
      Flag.withDescription(
        "At the end, print the captured logs of the local Worker, also when the command fails, reaches a time limit, or is stopped with Ctrl-C. Use it to see why a step does not finish."
      ),
      Flag.withDefault(false)
    ),
    costLimit: Flag.String("cost-limit").pipe(
      Flag.withDescription(
        "Set the daily Owner Cost Limit of the Owner before the messages: a USD number of 0 or more, or unlimited. A limit of 0 is reached at once, so the first reply Turn gets the fixed text and the fake model gets no call."
      ),
      Flag.optional
    ),
    remoteBrowser: Flag.Boolean("remote-browser").pipe(
      Flag.withDescription(
        "Start the BROWSER binding of the Worker as a remote binding on the Cloudflare account of wrangler login, so read_page reads the real page through Browser Run. Each read costs browser time on that account, so it needs the approval of the repository owner. Use it with a message that starts with 'read page: '."
      ),
      Flag.withDefault(false)
    ),
    chrome: Flag.Literals("chrome", chromeSites).pipe(
      Flag.withDescription(
        "Run the Browser Tasks of the Worker on Google Chrome of this machine. booking-site: Chrome reaches only the test booking site, and the command prints what the site received. Use it with 'job: form|booking' or 'job: form|contact|<text>'. web: Chrome reaches the real web. Use it only with --real-model."
      ),
      Flag.optional
    ),
    siteSwitches: Flag.Literals("site-switch", siteSwitches).pipe(
      Flag.withDescription(
        "Turn on a switch of the booking site before the messages, with --chrome booking-site. The flag repeats."
      ),
      Flag.atLeast(0)
    ),
    realModel: Flag.Boolean("real-model").pipe(
      Flag.withDescription(
        "Send the model calls to the real model through AI Gateway. It uses the network and costs money, so it needs the approval of the repository owner. Reads AI_GATEWAY_URL and AI_GATEWAY_TOKEN from the environment or .dev.vars. --traces shows the cost."
      ),
      Flag.withDefault(false)
    ),
    anthropicKey: Flag.Boolean("anthropic-key").pipe(
      Flag.withDescription(
        "Start the Worker as an Instance with only an Anthropic key: model calls go to a fake Anthropic API, there is no AI Gateway token, and Web Search is off."
      ),
      Flag.withDefault(false)
    ),
    expireApprovals: Flag.Boolean("expire-approvals").pipe(
      Flag.withDescription(
        "Start the Worker with an Approval expiry of 2 seconds, so an Approval expires before the next message. Use it with --mcp and a message that starts with 'mcp-archive: ', then 'brief soon', to see the Brief name the expired Approval."
      ),
      Flag.withDefault(false)
    ),
    reminderCheck: Flag.Literals("reminder-check", reminderCheckModes).pipe(
      Flag.withDescription(
        "Start the Worker with a Reminder check 5 seconds before the due time. 'at-cap' also sets the daily cap of the work that Billy starts to 0, so no check runs. Use it with 'remind with check: <text>', which is due in 30 to 90 seconds. 'already done: <words>' answers it, a kept Note gives the help, and a Reminder text that starts with 'model unavailable: ' makes the check fail."
      ),
      Flag.optional
    ),
  },
  ({
    contains,
    message,
    waitForLaterMessage,
    burst,
    forward,
    forwardFirst,
    replyToPreviousReply,
    mcp,
    mcpReworded,
    approve,
    choice,
    afterPress,
    pairPhone,
    pairPhonePage,
    openPage,
    openPageOut,
    liveView,
    liveViewOut,
    liveViewZoom,
    liveViewStopAt,
    share,
    sayAboutPage,
    expireApprovals,
    reminderCheck,
    remoteBrowser,
    anthropicKey,
    chrome,
    siteSwitches: turnedOn,
    realModel,
    costLimit,
    inputTokens,
    historyTokens,
    historyTokensAfter,
    summaryTokens,
    modelRequest,
    metrics,
    workerLogs,
    traces,
    review,
    logValues,
    failures: showFailures,
  }) =>
    requestReply({
      inputTokens: Option.getOrUndefined(inputTokens),
      historyTokens: Option.getOrUndefined(historyTokens),
      historyTokensAfter,
      summaryTokens: Option.getOrUndefined(summaryTokens),
      modelRequest,
      metrics,
      workerLogs,
      traces,
      reviewAnswers: review.map(scriptedReviewOf),
      logValues,
      approve,
      choice: Option.getOrUndefined(choice),
      afterPress,
      pairPhone,
      pairPhonePage: Option.getOrUndefined(pairPhonePage),
      openPage,
      openPageOut: Option.getOrUndefined(openPageOut),
      liveView: liveView
        ? {
            out: Option.getOrUndefined(liveViewOut),
            zoom: liveViewZoom,
            stopAt: Option.getOrUndefined(liveViewStopAt),
          }
        : undefined,
      share,
      sayAboutPage,
      expireApprovals,
      reminderCheck: Option.getOrUndefined(reminderCheck),
      remoteBrowser,
      anthropicKey,
      chrome: Option.getOrUndefined(chrome),
      siteSwitches: turnedOn,
      realModel,
      costLimit: Option.getOrUndefined(costLimit),
      failures: showFailures,
      forward: Option.getOrUndefined(forward),
      forwardFirst,
      replyToPreviousReply,
      contains: Option.getOrUndefined(contains),
      waitForLaterMessage,
      burst,
      mcp,
      mcpReworded,
      messages: message.length === 0 ? ["Hello agent"] : message,
    }).pipe(Effect.flatMap(Console.log))
).pipe(
  Command.withDescription(
    "Start the Worker locally with temporary storage, a fake Telegram API, and a fake model. Add an Owner, send a sample Telegram text message, and check that the last reply contains the text. No network, except with --real-model, --remote-browser, and --chrome web."
  )
);
