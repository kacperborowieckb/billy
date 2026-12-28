import { spokenChange } from "./spoken-change.ts";
import type { SpokenChange } from "./spoken-change.ts";
import type { ChangeWords } from "./tool-change.ts";

export const spokenChangeOfWords: Readonly<Record<ChangeWords, SpokenChange>> =
  {
    "new Note": spokenChange("save", "a note"),
    "change to a Note": spokenChange("change", "a note"),
    "change to an Open Loop": spokenChange("mark", "a note as done"),
    "change to the Profile": spokenChange("change", "what I know about you"),
    "change to the Contact Details": spokenChange(
      "change",
      "your contact details"
    ),
    "save of a habit": spokenChange("learn", "a new habit"),
    "change to the time zone": spokenChange("change", "your time zone"),
    "change to Quiet Hours": spokenChange("change", "your quiet hours"),
    "change to the message Budget": spokenChange(
      "change",
      "how many messages I send you a day"
    ),
    "change to the Identity Preset": spokenChange("change", "how I sound"),
    "change to the Detail Level": spokenChange("change", "how much I say"),
    "change to coaching": spokenChange("change", "how I coach you"),
    "change to a mute": spokenChange("change", "what I write to you about"),
    "change to the pause of your own work": spokenChange(
      "change",
      "what I do by myself"
    ),
    "change to the Brief": spokenChange("change", "your morning brief"),
    "change to a setting": spokenChange("change", "a setting"),
    "new Schedule": spokenChange("set", "that reminder"),
    "change to a Schedule": spokenChange("change", "that reminder"),
    "new Routine": spokenChange("set up", "that routine"),
    "new watch": spokenChange("set up", "that watch"),
    "change to a watch": spokenChange("change", "that watch"),
    "new Stored Script": spokenChange("set up", "that automation"),
    "change to a Stored Script": spokenChange("change", "that automation"),
    "change to a Work Log": spokenChange("change", "my work notes"),
    "new permission": spokenChange("save", "that permission"),
    "change to a Routine": spokenChange("change", "that routine"),
    "new Goal Plan": spokenChange("start", "a plan for that goal"),
    "change to a Goal Plan": spokenChange("change", "the plan for that goal"),
    "new Planned Job": spokenChange("plan", "work for that goal"),
    "change to a Planned Job": spokenChange(
      "change",
      "the work planned for that goal"
    ),
    "change to a page": spokenChange("change", "that page"),
    "delete of a page": spokenChange("delete", "that page"),
    "Routine log": spokenChange("log", "that"),
    "check-in answer": spokenChange("log", "that check-in"),
    "undo of a change": spokenChange("undo", "that change"),
    "change in a connected service": spokenChange(
      "make",
      "a change in one of your connected services"
    ),
    "disconnect of a service": spokenChange("disconnect", "that service"),
    "stop of a Background Job": spokenChange("stop", "that work"),
  };
