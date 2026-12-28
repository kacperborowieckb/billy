import type { ConnectableService } from "../../eval/eval-contract.ts";
import type { BackgroundRunEvent } from "./eval-case.ts";

export const forgetJobsText =
  "No Owner message. The Owner made a Forget of their Background Jobs.";

export const serviceNames: Readonly<Record<ConnectableService, string>> = {
  gmail: "Gmail",
  calendar: "Google Calendar",
  notion: "Notion",
};

export const backgroundRunText = (event: BackgroundRunEvent) => {
  switch (event.run) {
    case "night_review": {
      return "No Owner message. The Night Review ran.";
    }
    case "quiet_look": {
      return "No Owner message. A Quiet Look ran.";
    }
    case "brief": {
      return "No Owner message. The Brief ran.";
    }
    case "reminder": {
      return `No Owner message. The Reminder "${event.text}" was due${event.modelIsDown === true ? " while the model was down" : ""}.`;
    }
    default: {
      return `No Owner message. A ${event.run === "follow_up" ? "follow-up" : "Scheduled Task"} ran with the prompt: ${event.prompt}`;
    }
  }
};
