import { effectInputSchema, NoToolInput } from "../model-gateway/agent-tool.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import { jobOnlyAbilitiesText } from "./job-only-abilities.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";
import type { JobRefusal } from "./start-job.ts";

const finishHereText =
  "Nothing runs in the background. Do what you can in this run, and write the message to the Owner.";

export const handOverAfterWorkMessage = `Code did not start a Background Job, because this run already made a change, or a call of it failed or waits for the Owner. ${finishHereText}`;

export const handOverAfterOutsideTextMessage = `Code did not start a Background Job, because this run already read text that other people may have written. ${finishHereText}`;

export const handOverRefusalMessages: Readonly<Record<JobRefusal, string>> = {
  no_consent: `Code did not start a Background Job, because the Owner did not write or approve the text of this work. ${finishHereText}`,
  paused:
    "Code did not start a Background Job, because the Owner paused the work that you start by yourself.",
  budget_spent: `Code did not start a Background Job, because the daily limit for Scheduled Tasks is reached. ${finishHereText}`,
  already_running: `Code did not start a second Background Job, because the job of an earlier run of this work still runs. ${finishHereText}`,
  no_free_place: `Code did not start a Background Job, because too many jobs run. ${finishHereText}`,
  not_started: `The Background Job could not be started. ${finishHereText}`,
};

export const handedOverOutput = { started: true } as const;

export const handOverRule = `When this work needs more than one short run, such as a browser or many steps, call ${startBackgroundJobToolName} first, before you read anything. The job then does the work and sends the one message, and this run ends. Else do the work here.`;

export const handOverToJobTool = outcomeTool({
  ability: {
    group: "Background Jobs",
    hint: "Give this work to a job when it needs more than one short run.",
    core: true,
  },
  description: `Give the work of this run to a Background Job, and end this run with no message. ${jobOnlyAbilitiesText} Use it only when the work needs more than one short run, and call it before any other tool: code refuses it after this run read text that other people may have written, or made a change. It takes no input: code gives the job the words of the Owner for this work and the data of this run. The job sends the one message.`,
  inputSchema: effectInputSchema(NoToolInput),
});
