import { effectInputSchema, NoToolInput } from "../model-gateway/agent-tool.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";

export const staySilentToolName = "stay_silent";

export const silenceAfterChangeMessage =
  "Silence refused: this Turn changed Owner data. Answer the Owner with a short text that says what you did, or react with one emoji.";

export const silenceAfterFailureMessage =
  "Silence refused: a tool call that changes Owner data failed in this Turn. Answer the Owner with a text that says what did not work.";

export const silenceBesideReceiptMessage =
  "Silence refused: code adds a Receipt line under your message, so the Owner must get a text reply. Answer the Owner with a short text that says what you did.";

export const silenceAcceptedOutput = { outcome: "silent" } as const;

export const staySilentTool = outcomeTool({
  ability: {
    group: "Answers without text",
    hint: "Send nothing when the message of the Owner is itself a close.",
    core: true,
  },
  description:
    'End the Turn without sending anything. Use it only when the Owner message is itself a close that needs nothing back, such as only an emoji or a thumbs up. A reaction to it would only repeat it. Answer "ok", "thanks", or "good" with a reaction instead. Never use it when you changed something in this Turn, when something failed, or when the Owner asked a question or asked for something. Code refuses it in those cases. Then answer with a text, or with a reaction only when a change succeeded and the Owner asked no question.',
  inputSchema: effectInputSchema(NoToolInput),
});

export const staySilentSection = `A message of the Owner can itself be a close that needs nothing back, such as only an emoji or a thumbs up. Then call ${staySilentToolName} instead of writing a reply, and write nothing else. Answer a short acknowledgement such as "ok", "thanks", or "got it" with a reaction, not with silence. Do not reply just to reply. Never call ${staySilentToolName} when you changed or tried to change something in this Turn, when the Owner asked a question or asked for something, or when something failed. Answer a question or a failure with a text. After a change that succeeded, a reaction is enough.`;
