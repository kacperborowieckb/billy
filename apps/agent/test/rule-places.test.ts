import { beforeAll, describe, expect, it } from "vitest";

import { browserLookUpRule } from "../src/background-job/browser-look-up-rule.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { scriptUseRule } from "../src/code-mode/script-use-rule.ts";
import type { AgentTools } from "../src/model-gateway/agent-tool.ts";
import {
  answerFormRule,
  chatPageOfferRule,
  proactivePageOfferRule,
} from "../src/personal-agent/answer-form-rule.ts";
import { mainConversationInstructions } from "../src/personal-agent/main-conversation-instructions.ts";
import { proactiveInstructions } from "../src/personal-agent/proactive-section.ts";
import { scheduledTaskInstructions } from "../src/personal-agent/scheduled-task-section.ts";
import { systemPrompt } from "../src/personal-agent/system-prompt.ts";
import { triggerInstructions } from "../src/personal-agent/trigger-section.ts";
import { everyToolSet } from "./every-tool-set.ts";

interface RulePlaces {
  readonly group: string;
  readonly inSystemText: readonly string[];
  readonly inDescriptions: Readonly<Record<string, readonly string[]>>;
}

const rulePlaces: readonly RulePlaces[] = [
  {
    group: "Notes and Open Loops",
    inSystemText: [
      "Never ask the Owner if you should keep it",
      "When the Owner says that something is done, dropped, or replaced by something else",
      "Create no new Note for a follow-up",
      "shows more linked Notes than it returned",
    ],
    inDescriptions: {
      capture_note: [
        "localDueTime when it has a due date",
        'A fact, such as "Tom likes Osteria", gets no Open Loop',
      ],
      list_open_loops: [
        "the earliest due first, then the ones with no due date",
        "answer with the due ones first, with their local due time",
      ],
    },
  },
  {
    group: "Files",
    inSystemText: [
      "with its File id as fileId",
      "Answer only from the text that the tool returns",
      "Never ask the Owner to send a File again",
      "a comparison of numbers over Notes, File extracts",
    ],
    inDescriptions: {
      read_file: [
        "read the parts that you need",
        "Never add numbers from Files yourself",
      ],
      find_files: ["To make a change for each File"],
    },
  },
  {
    group: "the Profile and style rules",
    inSystemText: [
      "You never write a style rule yourself",
      "In your reply to a message of the Owner, call learn_style in each of these cases",
      "give as text exactly the words of the Owner",
    ],
    inDescriptions: {
      learn_style: [
        "reads only the Owner's own messages",
        "Follow the rules at once",
      ],
      update_profile: ["It refuses each add and removal of a style rule"],
    },
  },
  {
    group: "Forget",
    inSystemText: [
      "When the Owner asks you to forget, delete, or erase something for good",
      "Only a tap of the Owner deletes",
      "Never prepare a Forget for text from outside",
      "Pick no id that the words do not cover",
      "Call it only in a reply to a message that the Owner wrote",
    ],
    inDescriptions: {
      forget_preview: [
        "Code expands the set and adds the copies in the chat history",
      ],
    },
  },
  {
    group: "Undo and the list of changes",
    inSystemText: [
      "When the Owner asks in words to undo a change",
      "An undo runs at once, and waits for a tap only after text from outside in the same Turn",
      "When more than one fits, ask which one",
      "When the Owner asks what you changed",
    ],
    inDescriptions: {
      undo_receipt_item: [
        "code puts back the state from before that change and nothing else",
      ],
      list_changes: ["An empty list means that you changed nothing"],
    },
  },
  {
    group: "Schedules and follow-ups",
    inSystemText: [
      "first keep what it is about with capture_note",
      "you must know the time zone of the Owner",
      "A cancel runs at once, also after text from outside",
      "Never guess an id.",
      "Follow up on an Open Loop yourself",
      "set one follow-up (set_schedule) before the due time",
      "has had no change for about a day, set one check",
      "Set no follow-up for an Open Loop that is closed",
    ],
    inDescriptions: {
      set_schedule: [
        "such as a Reminder. With RunPrompt",
        "never compute a UTC offset",
        "does not work yet: say so",
        "code writes the stored prompt",
        "the result says focusNotStored",
        "for a repeating Schedule how it repeats",
      ],
      list_schedules: ["give the local weekday, date, and time of each"],
    },
  },
  {
    group: "Routines",
    inSystemText: [
      "with no message of yours",
      "use change_routine for both",
      "A weekly target is the target {perWeek, field?} of a change",
      "Raise a target at most 10% a step",
      "Give no advice about calories, medicine, or pain",
      "For technique tips and plans, use web search",
    ],
    inDescriptions: {
      change_routine: [
        "set the dayMeaning of the Tracker",
        "coaching {level?, mute?, unmute?} sets the Coaching Level",
      ],
      routines: ["Never compute numbers yourself"],
    },
  },
  {
    group: "the settings",
    inSystemText: [
      "When the Owner says where they live or gives their time zone",
      "When the Owner asks about their Quiet Hours",
      "When the Owner says when you may or may not message them",
      "When the Owner asks how often you may message them",
      "When the Owner says how many messages a day they accept",
      "When the Owner asks in words to change how you sound",
      'When the Owner says "less of this"',
      '"Less" means less often, not never',
      "ask no yes or no question",
      "still arrive in Quiet Hours",
      "A follow-up over the Budget goes into the next Brief",
      "A muted Open Loop appears only in the Brief",
      "The voice never changes the length of a message",
      "When the Owner wants it to stop for good",
    ],
    inDescriptions: {
      settings: [
        "Give no input of another op",
        "A Brief that was at the old end moves to the new end",
        "The Brief still comes",
        "Write your reply after the change in the returned voice",
        "An undo with scope kind also removes the Open Loop mutes of those kinds",
      ],
    },
  },
  {
    group: "watches and Stored Scripts",
    inSystemText: [
      "sends one message when it finds something new",
      "Nothing is watched before the Owner taps Start on the card",
      "Nothing runs before the Owner taps Start on the card",
      "A watch of the Owner speaks for itself",
    ],
    inDescriptions: {
      triggers: ["code runs this Stored Script on each new match"],
      stored_scripts: ["Code refuses any other change at each run"],
    },
  },
  {
    group: "Background Jobs",
    inSystemText: [
      "Code takes the goal from the Owner's own words",
      "with what you will do and that the result comes as a message",
      "Show no plan and no cost",
      "When the Owner asks what runs in the background",
      "When the Owner adds to or changes a running job in their own words",
      "When the Owner says to stop a job",
    ],
    inDescriptions: {
      start_background_job: ["The chat stays free meanwhile"],
      message_background_job: ["The next step of the job reads them"],
      stop_background_job: ["code stops none and gives you the list"],
    },
  },
  {
    group: "the Billy app",
    inSystemText: [
      "When the Owner asks to connect, pair, or set up the app on a phone",
      "Code sends a Connect your phone button only after a call of connect_phone succeeded in this Turn",
      "The page that the button opens shows a QR code and a link for the app",
      "When the Owner asks to see, remove, or revoke a paired phone or device",
      "You cannot revoke a device yourself",
    ],
    inDescriptions: {
      connect_phone: ["pairs the Billy app on an iPhone with this chat"],
      show_devices: ["Offer the Owner a Your devices button"],
    },
  },
  {
    group: "Proposals",
    inSystemText: [
      "When the Owner asks for a change, do it with its own tool",
      "An old Open Loop to close, a plan, and a set of writes",
      "Write a text of your own before the call",
      "Never ask the Owner to type yes when a button can do the work",
      "Nothing changes before the tap",
      "A tap on a Choice does only what that button says",
      "or when the offer no longer fits",
    ],
    inDescriptions: {
      make_proposal: [
        "Put the related changes that one decision covers",
        "Each Choice is one button with at most 10 actions",
        "When the Owner cannot undo a change, code adds Details",
        "A change in a connected service never counts as one that the Owner can undo",
      ],
      withdraw_proposal: [
        "Its buttons close and its message shows that it was withdrawn",
        "It cannot withdraw a single Approval or a question of a service",
      ],
    },
  },
  {
    group: "answers without text and the first setup",
    inSystemText: [
      "call stay_silent instead of writing a reply",
      "Never call stay_silent when you changed or tried to change something",
      "A reaction is your usual answer to an acknowledgement",
      'When the Turn context has an "Onboarding:" line, follow it',
    ],
    inDescriptions: {
      stay_silent: ["Code refuses it when the Owner must get an answer"],
      react: ['"done with the report" can get'],
      end_onboarding: ["It takes no input and saves nothing else"],
    },
  },
];

let tools: AgentTools = {};

let systemText = "";

const systemTextWith = (runTools: AgentTools) =>
  systemPrompt({
    behavior: defaultBehaviorConfig,
    tools: runTools,
    instructions: mainConversationInstructions([]),
  });

const descriptionsWith = (rule: string) =>
  Object.entries(tools).flatMap(([name, { description }]) =>
    description.includes(rule) ? [name] : []
  );

beforeAll(async () => {
  const { ownerMessage = {} } = await everyToolSet();
  tools = ownerMessage;
  systemText = systemTextWith(tools);
});

describe("The rule for when to write a Script", () => {
  it("is in the system text only of a run that has run_script", async () => {
    const { ownerMessage = {}, proactive = {} } = await everyToolSet();

    expect(systemTextWith(ownerMessage)).toContain(scriptUseRule);
    expect(systemTextWith(proactive)).not.toContain(scriptUseRule);
  });
});

describe("The rule for when to look something up with a browser", () => {
  it("is in the system text only of a run that can start a Background Job", async () => {
    const { ownerMessage = {}, proactive = {} } = await everyToolSet();
    const pageLimit = "You cannot do anything else on a page in this chat.";

    expect(systemTextWith(ownerMessage)).toContain(browserLookUpRule);
    expect(systemTextWith(ownerMessage)).not.toContain(pageLimit);
    expect(systemTextWith(proactive)).not.toContain(browserLookUpRule);
    expect(systemTextWith(proactive)).toContain(pageLimit);
  });
});

describe("The rules for the form of an answer and for the offer of a page", () => {
  it("let only a run that can make a page choose one", async () => {
    const { ownerMessage = {}, proactive = {} } = await everyToolSet();

    expect(systemTextWith(ownerMessage)).toContain(answerFormRule);
    expect(systemTextWith(proactive)).not.toContain(answerFormRule);
  });

  it("let a Proactive Turn offer a page in words and never make it", async () => {
    const { proactive = {} } = await everyToolSet();

    expect(systemText).toContain(chatPageOfferRule);
    expect(proactiveInstructions).toContain(proactivePageOfferRule);
    expect(proactive).not.toHaveProperty(billyPagesToolName);
  });
});

describe("The rule that a run with no Owner message offers no new Note", () => {
  const rule = "cannot offer to keep a new Note";
  const otherOffer = "Offer the other change without the Note";

  it.each([
    ["a Scheduled Task", scheduledTaskInstructions],
    ["a Proactive Turn", proactiveInstructions],
    ["a Trigger Turn", triggerInstructions],
  ])("is one time in the instructions of %s", (_run, instructions) => {
    expect(instructions.split(rule)).toHaveLength(2);
    expect(instructions.split(otherOffer)).toHaveLength(2);
  });

  it("is in no description and not in the system text of an Owner message", () => {
    expect(descriptionsWith(rule)).toStrictEqual([]);
    expect(systemText).not.toContain(rule);
  });
});

describe.each(rulePlaces)(
  "The rules of $group",
  ({ inSystemText, inDescriptions }) => {
    it("that join several tools, protect, or say when to think of a tool are only in the system text", () => {
      for (const rule of inSystemText) {
        expect(systemText.split(rule), rule).toHaveLength(2);
        expect(descriptionsWith(rule), rule).toStrictEqual([]);
      }
    });

    it("that say how to use one tool are in its description and not in the system text", () => {
      for (const [name, rules] of Object.entries(inDescriptions)) {
        for (const rule of rules) {
          expect(descriptionsWith(rule), rule).toStrictEqual([name]);
          expect(systemText, rule).not.toContain(rule);
        }
      }
    });
  }
);
